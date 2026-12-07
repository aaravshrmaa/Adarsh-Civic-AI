import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  type MapMouseEvent,
  useMap,
} from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin, Phone, Plus } from 'lucide-react';
import { getSeverityColor } from '../shared/helplines.ts';
import { formatInrCompact } from '../shared/regression.ts';
import type { CivicReport, ReportLocation, SeverityTier } from '../shared/types.ts';
import { PlacesSearchInput, type SelectedPlaceResult } from './PlacesSearchInput.tsx';
import { ResilientImage } from './ResilientImage.tsx';

const INDIA_CENTER = { lat: 20.5937, lng: 78.9629 };

const MapCameraController: React.FC<{ focus: { lat: number; lng: number; zoom?: number } | null }> = ({
  focus,
}) => {
  const map = useMap('full-civic-map');
  const lat = focus?.lat;
  const lng = focus?.lng;
  const zoom = focus?.zoom;

  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    map.panTo({ lat, lng });
    if (zoom !== undefined) {
      map.setZoom(zoom);
    }
  }, [map, lat, lng, zoom]);

  return null;
};

interface FullMapViewProps {
  hasMapsKey: boolean;
  reports: CivicReport[];
  focusedReportId: string | null;
  onSelectReport: (report: CivicReport) => void;
  onStartReportAtLocation: (loc: ReportLocation) => void;
  onNotify: (msg: string) => void;
}

export const FullMapView: React.FC<FullMapViewProps> = ({
  hasMapsKey,
  reports,
  focusedReportId,
  onSelectReport,
  onStartReportAtLocation,
  onNotify,
}) => {
  const [tierFilter, setTierFilter] = useState<'All' | SeverityTier>('All');
  const [activeId, setActiveId] = useState<string | null>(focusedReportId);
  const [cameraFocus, setCameraFocus] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null,
  );
  const [draftPin, setDraftPin] = useState<ReportLocation | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const pinnedReports = useMemo(() => {
    return reports.filter((r) => {
      if (!r.location) return false;
      if (tierFilter !== 'All' && r.severityTier !== tierFilter) return false;
      return true;
    });
  }, [reports, tierFilter]);

  useEffect(() => {
    if (!focusedReportId) return;
    const match = reports.find((r) => r.id === focusedReportId);
    if (match?.location) {
      setActiveId(match.id);
      setCameraFocus({ lat: match.location.lat, lng: match.location.lng, zoom: 15 });
    }
  }, [focusedReportId, reports]);

  const activeReport = useMemo(
    () => pinnedReports.find((r) => r.id === activeId) ?? null,
    [pinnedReports, activeId],
  );

  const reverseAndDropDraft = async (lat: number, lng: number, source: ReportLocation['source']) => {
    const base: ReportLocation = {
      lat,
      lng,
      formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      city: '',
      state: '',
      postalCode: '',
      landmarkNote: '',
      source,
    };
    setDraftPin(base);
    setActiveId(null);

    try {
      const resp = await fetch(`/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
      if (resp.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        return;
      }
      const data = await resp.json();
      if (data?.error?.status === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        return;
      }
      if (resp.ok && data?.formattedAddress) {
        setDraftPin({
          ...base,
          formattedAddress: data.formattedAddress,
          city: data.city || '',
          state: data.state || '',
          postalCode: data.postalCode || '',
        });
      }
    } catch {
      // Keep raw coordinates
    }
  };

  const handleMapClick = (e: MapMouseEvent) => {
    const ll = e.detail?.latLng;
    if (!ll) return;
    void reverseAndDropDraft(ll.lat, ll.lng, 'map_click');
  };

  const handlePlaceSelect = (place: SelectedPlaceResult) => {
    setCameraFocus({ lat: place.lat, lng: place.lng, zoom: 15 });
    setDraftPin({
      lat: place.lat,
      lng: place.lng,
      formattedAddress: place.formattedAddress,
      city: place.city,
      state: place.state,
      postalCode: place.postalCode,
      landmarkNote: '',
      source: 'places_search',
    });
    setActiveId(null);
  };

  const handleMyLocation = () => {
    if (!navigator.geolocation) {
      onNotify('Geolocation is not available in this browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCameraFocus({ lat, lng, zoom: 15 });
        void reverseAndDropDraft(lat, lng, 'gps');
        onNotify('Centered on your live GPS coordinates.');
      },
      () => {
        setIsLocating(false);
        onNotify('Location access denied. Search or click on the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#111111]">
            Interactive Civic Map
          </h1>
          <p className="text-sm text-[#5E5E69] mt-1">
            {pinnedReports.length} pinned report{pinnedReports.length === 1 ? '' : 's'} · Click anywhere on the map to drop a pin and scan a defect
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFEFF2] rounded-xl overflow-x-auto self-start md:self-auto">
          {(['All', 'Critical', 'High', 'Moderate', 'Low'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tierFilter === tier
                  ? 'bg-white text-[#111111] shadow-xs'
                  : 'text-[#5E5E69] hover:text-[#111111]'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Issue Rail */}
        <div className="lg:col-span-4 bg-white rounded-3xl border border-[#E8E8ED] p-4 flex flex-col gap-3 max-h-[600px]">
          {hasMapsKey && (
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <PlacesSearchInput
                  onSelectPlace={handlePlaceSelect}
                  placeholder="Jump to city or road..."
                />
              </div>
              <button
                type="button"
                onClick={handleMyLocation}
                disabled={isLocating}
                aria-label="Center on my GPS location"
                className="w-11 h-11 rounded-xl bg-[#111111] text-white hover:bg-[#262626] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isLocating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crosshair className="w-4 h-4" />
                )}
              </button>
            </div>
          )}

          {draftPin && (
            <div className="bg-[#F6F6F8] rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111]">Selected Map Pin</p>
                  <p className="text-xs text-[#5E5E69] line-clamp-2 mt-0.5">
                    {draftPin.formattedAddress}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onStartReportAtLocation(draftPin)}
                  className="flex-1 h-9 px-3 rounded-xl bg-[#111111] text-white text-xs font-medium hover:bg-[#262626] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Scan Defect Here</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPin(null)}
                  className="h-9 px-3 rounded-xl bg-white border border-[#E8E8ED] text-xs font-medium text-[#5E5E69] cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-[#F0F0F4] pr-0.5">
            {pinnedReports.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <p className="text-sm font-semibold text-[#111111]">No pinned issues yet</p>
                <p className="text-xs text-[#686873] leading-relaxed">
                  Click anywhere on the Google Map to drop a pin, or attach GPS coordinates when saving a scanned photo. Only real user-pinned Google Maps locations appear here.
                </p>
              </div>
            ) : (
              pinnedReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setActiveId(r.id);
                    setDraftPin(null);
                    if (r.location) {
                      setCameraFocus({ lat: r.location.lat, lng: r.location.lng, zoom: 15 });
                    }
                  }}
                  className={`w-full text-left py-3 px-2.5 rounded-xl transition-colors flex items-center gap-3 cursor-pointer ${
                    activeId === r.id ? 'bg-[#F6F6F8]' : 'hover:bg-[#FAFAFC]'
                  }`}
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#EFEFF2] shrink-0">
                    <ResilientImage
                      src={r.imageDataUrl}
                      alt={r.stage1.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#111111] truncate">{r.stage1.title}</p>
                    <p className="text-[11px] text-[#686873] truncate mt-0.5">
                      {r.location?.formattedAddress}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#5E5E69] mt-0.5">
                      <span style={{ color: getSeverityColor(r.severityTier) }} className="font-semibold">
                        {Math.round(r.predictions.severity.predicted)}/100 {r.severityTier}
                      </span>{' '}
                      · {formatInrCompact(r.predictions.repairCostInr.predicted)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Interactive Google Map */}
        <div className="lg:col-span-8 bg-white rounded-3xl border border-[#E8E8ED] overflow-hidden h-[460px] lg:h-[600px] relative">
          {hasMapsKey ? (
            <GoogleMap
              id="full-civic-map"
              mapId="DEMO_MAP_ID"
              defaultCenter={
                pinnedReports[0]?.location
                  ? { lat: pinnedReports[0].location.lat, lng: pinnedReports[0].location.lng }
                  : INDIA_CENTER
              }
              defaultZoom={pinnedReports.length > 0 ? 12 : 4.8}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              <MapCameraController focus={cameraFocus} />

              {pinnedReports.map((r) => {
                if (!r.location) return null;
                const color = getSeverityColor(r.severityTier);
                const selected = r.id === activeId;
                return (
                  <AdvancedMarker
                    key={r.id}
                    position={{ lat: r.location.lat, lng: r.location.lng }}
                    title={`${r.stage1.title} (${r.predictions.severity.predicted}/100 ${r.severityTier})`}
                    zIndex={selected ? 50 : Math.round(r.predictions.severity.predicted)}
                    onClick={() => {
                      setActiveId(r.id);
                      setDraftPin(null);
                    }}
                  >
                    <div
                      className={`flex items-center justify-center rounded-full text-white font-mono text-xs font-semibold tabular-nums shadow-md border-2 border-white transition-transform cursor-pointer ${
                        selected ? 'w-11 h-11 scale-110' : 'w-9 h-9 hover:scale-105'
                      }`}
                      style={{ backgroundColor: color }}
                    >
                      {Math.round(r.predictions.severity.predicted)}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {draftPin && (
                <AdvancedMarker
                  position={{ lat: draftPin.lat, lng: draftPin.lng }}
                  title="New report pin"
                  zIndex={60}
                >
                  <div className="w-9 h-9 rounded-full bg-[#111111] text-white border-2 border-white shadow-lg flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </div>
                </AdvancedMarker>
              )}

              {activeReport && activeReport.location && (
                <InfoWindow
                  position={{
                    lat: activeReport.location.lat,
                    lng: activeReport.location.lng,
                  }}
                  pixelOffset={[0, -28]}
                  onCloseClick={() => setActiveId(null)}
                >
                  <div className="w-60 p-1 text-[#111111] font-sans space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-semibold"
                        style={{ color: getSeverityColor(activeReport.severityTier) }}
                      >
                        {activeReport.severityTier} · {activeReport.predictions.severity.predicted}/100
                      </span>
                      <span className="font-mono text-[10px] text-[#686873] tabular-nums">
                        {activeReport.id}
                      </span>
                    </div>
                    <p className="text-sm font-semibold leading-snug">{activeReport.stage1.title}</p>
                    <p className="text-xs text-[#5E5E69]">
                      {activeReport.routing.shortName} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatInrCompact(activeReport.predictions.repairCostInr.predicted)}
                      </span>{' '}
                      · {activeReport.predictions.slaHours.predicted} hrs
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onSelectReport(activeReport)}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#111111] text-white text-xs font-medium cursor-pointer"
                      >
                        Open Ticket
                      </button>
                      {activeReport.routing.helplines[0] && (
                        <a
                          href={`tel:${activeReport.routing.helplines[0].number}`}
                          className="h-8 px-2.5 rounded-lg bg-[#EFEFF2] text-[#111111] font-mono text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" />
                          <span>{activeReport.routing.helplines[0].number}</span>
                        </a>
                      )}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F6F6F8]">
              <MapPin className="w-7 h-7 text-[#686873] mb-3" />
              <p className="text-sm font-semibold text-[#111111]">Google Maps key not available</p>
              <p className="text-xs text-[#686873] max-w-sm mt-1">
                Set up VITE_GOOGLE_MAPS_API_KEY in Settings &gt; Secrets to load interactive pins and Places search.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
