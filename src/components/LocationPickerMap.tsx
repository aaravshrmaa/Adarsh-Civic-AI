import React, { useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  type MapMouseEvent,
  useMap,
} from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin } from 'lucide-react';
import type { ReportLocation, SeverityTier } from '../shared/types.ts';
import { getSeverityColor } from '../shared/helplines.ts';
import { PlacesSearchInput, type SelectedPlaceResult } from './PlacesSearchInput.tsx';

const INDIA_CENTER = { lat: 20.5937, lng: 78.9629 };

interface CameraSyncProps {
  target: { lat: number; lng: number } | null;
}

const CameraSync: React.FC<CameraSyncProps> = ({ target }) => {
  const map = useMap('picker-map');
  const lat = target?.lat;
  const lng = target?.lng;

  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    map.panTo({ lat, lng });
    const currentZoom = map.getZoom() ?? 5;
    if (currentZoom < 14) {
      map.setZoom(15);
    }
  }, [map, lat, lng]);

  return null;
};

interface LocationPickerMapProps {
  hasMapsKey: boolean;
  location: ReportLocation | null;
  onChange: (loc: ReportLocation | null) => void;
  severityTier: SeverityTier;
  severityScore: number;
  onNotify?: (msg: string) => void;
}

export const LocationPickerMap: React.FC<LocationPickerMapProps> = ({
  hasMapsKey,
  location,
  onChange,
  severityTier,
  severityScore,
  onNotify,
}) => {
  const [isLocating, setIsLocating] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [landmark, setLandmark] = useState(location?.landmarkNote ?? '');
  const [manualAddress, setManualAddress] = useState(location?.formattedAddress ?? '');

  useEffect(() => {
    setLandmark(location?.landmarkNote ?? '');
    if (location?.formattedAddress) {
      setManualAddress(location.formattedAddress);
    }
  }, [location?.landmarkNote, location?.formattedAddress]);

  const reverseGeocode = async (
    lat: number,
    lng: number,
    source: ReportLocation['source'],
  ) => {
    setIsGeocoding(true);
    setGeoError(null);

    // Immediately show coordinates so pin feedback is instant
    onChange({
      lat,
      lng,
      formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      city: '',
      state: '',
      postalCode: '',
      landmarkNote: landmark,
      source,
    });

    try {
      const resp = await fetch(`/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
      if (resp.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setGeoError('Geocoding quota reached. Exact GPS coordinates are still saved.');
        return;
      }
      const data = await resp.json();
      if (data?.error?.status === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setGeoError('Geocoding quota reached. Exact GPS coordinates are still saved.');
        return;
      }
      if (resp.ok && data?.formattedAddress) {
        setManualAddress(data.formattedAddress);
        onChange({
          lat,
          lng,
          formattedAddress: data.formattedAddress,
          city: data.city || '',
          state: data.state || '',
          postalCode: data.postalCode || '',
          landmarkNote: landmark,
          source,
        });
      }
    } catch {
      setGeoError('Could not look up street address; GPS coordinates saved.');
    } finally {
      setIsGeocoding(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGeoError('Browser geolocation is not supported on this device.');
      return;
    }
    setIsLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        onNotify?.('GPS location locked.');
        void reverseGeocode(lat, lng, 'gps');
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError('Location permission denied. Search an address or click directly on the map.');
        } else {
          setGeoError('Could not acquire GPS signal. Click on the map to pin the defect.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleMapClick = (e: MapMouseEvent) => {
    const latLng = e.detail?.latLng;
    if (!latLng) return;
    void reverseGeocode(latLng.lat, latLng.lng, 'map_click');
  };

  const handlePlaceSelect = (place: SelectedPlaceResult) => {
    setGeoError(null);
    setManualAddress(place.formattedAddress);
    onChange({
      lat: place.lat,
      lng: place.lng,
      formattedAddress: place.formattedAddress,
      city: place.city,
      state: place.state,
      postalCode: place.postalCode,
      landmarkNote: landmark,
      source: 'places_search',
    });
  };

  const pinColor = getSeverityColor(severityTier);

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        {hasMapsKey ? (
          <div className="flex-1 min-w-0">
            <PlacesSearchInput onSelectPlace={handlePlaceSelect} />
          </div>
        ) : (
          <input
            type="text"
            value={manualAddress}
            onChange={(e) => {
              const val = e.target.value;
              setManualAddress(val);
              if (val.trim()) {
                onChange({
                  lat: location?.lat ?? INDIA_CENTER.lat,
                  lng: location?.lng ?? INDIA_CENTER.lng,
                  formattedAddress: val,
                  city: location?.city ?? '',
                  state: location?.state ?? '',
                  postalCode: location?.postalCode ?? '',
                  landmarkNote: landmark,
                  source: 'manual',
                });
              }
            }}
            placeholder="Enter street address, area, city & PIN code..."
            className="flex-1 h-11 px-3.5 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-sm text-[#111111] placeholder:text-[#888894] focus:bg-white focus:border-[#111111] focus:outline-none"
          />
        )}

        <button
          type="button"
          onClick={handleUseGps}
          disabled={isLocating}
          className="h-11 px-4 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isLocating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Crosshair className="w-4 h-4" />
          )}
          <span>Use My GPS</span>
        </button>
      </div>

      {hasMapsKey ? (
        <div className="w-full h-[250px] rounded-2xl overflow-hidden border border-[#E8E8ED] bg-[#EFEFF2] relative">
          <GoogleMap
            id="picker-map"
            mapId="DEMO_MAP_ID"
            defaultCenter={location ? { lat: location.lat, lng: location.lng } : INDIA_CENTER}
            defaultZoom={location ? 15 : 4.5}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            onClick={handleMapClick}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <CameraSync target={location ? { lat: location.lat, lng: location.lng } : null} />
            {location && (
              <AdvancedMarker
                position={{ lat: location.lat, lng: location.lng }}
                title={location.formattedAddress}
              >
                <div
                  className="flex items-center justify-center w-9 h-9 rounded-full text-white font-mono text-xs font-semibold tabular-nums shadow-md border-2 border-white -translate-y-1"
                  style={{ backgroundColor: pinColor }}
                >
                  {Math.round(severityScore)}
                </div>
              </AdvancedMarker>
            )}
          </GoogleMap>
          {!location && (
            <div className="pointer-events-none absolute bottom-3 left-3 bg-white/95 backdrop-blur-sm text-[#111111] text-xs font-medium px-3 py-1.5 rounded-lg border border-[#E8E8ED] shadow-xs">
              Click anywhere on the map to drop a pin
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#F6F6F8] p-4 text-xs text-[#5E5E69]">
          Interactive map preview requires a Google Maps API key. You can still use GPS or type an address manually.
        </div>
      )}

      {geoError && <p className="text-xs text-[#B45309]">{geoError}</p>}

      {location && (
        <div className="flex items-start justify-between gap-3 pt-1 text-xs text-[#5E5E69]">
          <div className="flex items-start gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#111111] break-words">
                {isGeocoding ? 'Resolving street address...' : location.formattedAddress}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-[#686873] mt-0.5">
                {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                {location.postalCode ? ` · PIN ${location.postalCode}` : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      <input
        type="text"
        value={landmark}
        onChange={(e) => {
          const val = e.target.value;
          setLandmark(val);
          if (location) {
            onChange({ ...location, landmarkNote: val });
          }
        }}
        placeholder="Optional nearby landmark (e.g. opposite Metro Gate 2)"
        aria-label="Nearby landmark"
        className="w-full h-10 px-3.5 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-sm text-[#111111] placeholder:text-[#888894] focus:bg-white focus:border-[#111111] focus:outline-none transition-colors"
      />
    </div>
  );
};
