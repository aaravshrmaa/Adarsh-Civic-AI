import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';

export interface SelectedPlaceResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  city: string;
  state: string;
  postalCode: string;
}

interface PlacesSearchInputProps {
  onSelectPlace: (place: SelectedPlaceResult) => void;
  placeholder?: string;
  initialValue?: string;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceeded')
  );
}

interface AddressComponentLike {
  types?: string[];
  longText?: string | null;
}

interface LatLngLike {
  lat: number | (() => number);
  lng: number | (() => number);
}

interface PlaceLike {
  location?: LatLngLike | null;
  formattedAddress?: string | null;
  addressComponents?: AddressComponentLike[] | null;
  fetchFields: (options: { fields: string[] }) => Promise<unknown>;
}

interface FormattableTextLike {
  text?: string;
  toString: () => string;
}

interface PlacePredictionLike {
  placeId?: string;
  text?: FormattableTextLike | null;
  mainText?: FormattableTextLike | null;
  secondaryText?: FormattableTextLike | null;
  toPlace: () => PlaceLike;
}

interface AutocompleteSuggestionLike {
  placePrediction?: PlacePredictionLike | null;
}

type AutocompleteSessionTokenLike = object;

interface PlacesLibraryLike {
  AutocompleteSessionToken: new () => AutocompleteSessionTokenLike;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      sessionToken?: AutocompleteSessionTokenLike;
      includedRegionCodes?: string[];
      language?: string;
    }) => Promise<{ suggestions?: AutocompleteSuggestionLike[] }>;
  };
}

/**
 * Modern Places API (New) Autocomplete using AutocompleteSuggestion +
 * AutocompleteSessionToken + Place.fetchFields (zero legacy Autocomplete/PlacesService).
 * Docs: https://developers.google.com/maps/documentation/javascript/place-autocomplete-new?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */
export const PlacesSearchInput: React.FC<PlacesSearchInputProps> = ({
  onSelectPlace,
  placeholder = 'Search Indian street, locality, or landmark...',
  initialValue = '',
}) => {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryLike | null;
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionLike[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const sessionTokenRef = useRef<AutocompleteSessionTokenLike | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  // Close dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const trimmed = query.trim();

  // Debounced Places API (New) lookup with primitive-only deps & latched requestKey
  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 3) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setErrorMsg(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      setIsLoading(true);
      setErrorMsg(null);

      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['in'],
          language: 'en',
        });
        if (!cancelled) {
          setSuggestions(res?.suggestions ?? []);
          setIsOpen(true);
        }
      } catch (err) {
        if (!cancelled) {
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            setErrorMsg('Address lookup quota reached. You can click the map or type coordinates.');
          } else {
            setErrorMsg('Address suggestions unavailable. Click directly on the map to pin.');
          }
          setSuggestions([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, trimmed, retryCount]);

  const handleChoose = async (suggestion: AutocompleteSuggestionLike) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;

    setIsLoading(true);
    setErrorMsg(null);
    setIsOpen(false);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'addressComponents'],
      });
      // Reset session token after concluding a session with fetchFields
      sessionTokenRef.current = null;

      const loc = place.location;
      if (!loc) {
        setErrorMsg('Selected place did not include coordinates.');
        return;
      }
      const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
      const formattedAddress =
        place.formattedAddress || prediction.text?.toString() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      const comps = place.addressComponents ?? [];
      const findComp = (type: string) =>
        comps.find((c: AddressComponentLike) => c.types?.includes(type))?.longText ?? '';

      setQuery(formattedAddress);
      lastFetchedKeyRef.current = `${formattedAddress.trim()}::${retryCount}`;

      onSelectRef.current({
        lat,
        lng,
        formattedAddress,
        city: findComp('locality') || findComp('administrative_area_level_2'),
        state: findComp('administrative_area_level_1'),
        postalCode: findComp('postal_code'),
      });
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setErrorMsg('Could not fetch place details. Click on the map to drop a pin.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#888894] absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 3) setIsOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder}
          aria-label="Search location address"
          className="w-full h-11 pl-10 pr-9 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-sm text-[#111111] placeholder:text-[#888894] focus:bg-white focus:border-[#111111] focus:outline-none transition-colors"
        />
        {isLoading ? (
          <Loader2 className="w-4 h-4 text-[#5E5E69] animate-spin absolute right-3" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setErrorMsg(null);
              lastFetchedKeyRef.current = null;
            }}
            aria-label="Clear search"
            className="absolute right-2.5 p-1 text-[#888894] hover:text-[#111111] rounded-md"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {isOpen && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-30 mt-1.5 w-full bg-white border border-[#E8E8ED] rounded-2xl shadow-lg overflow-hidden max-h-60 overflow-y-auto"
        >
          {suggestions.map((s, idx) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            const main = pred.mainText?.text || pred.text?.toString() || 'Location';
            const secondary = pred.secondaryText?.text || '';
            return (
              <li key={pred.placeId || idx}>
                <button
                  type="button"
                  onClick={() => handleChoose(s)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-[#F6F6F8] transition-colors flex items-start gap-2.5 border-b border-[#F2F2F5] last:border-b-0"
                >
                  <MapPin className="w-4 h-4 text-[#5E5E69] shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-[#111111] truncate">{main}</span>
                    {secondary ? (
                      <span className="block text-xs text-[#686873] truncate">{secondary}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {errorMsg && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#5E5E69]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="font-medium text-[#111111] underline whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
