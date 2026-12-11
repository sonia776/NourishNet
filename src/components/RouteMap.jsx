import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useDonations } from './donationStore.js'

const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function makePinIcon(label, bgColor, ringColor = '#ffffff') {
  return L.divIcon({
    className: 'replate-leaflet-pin-wrap',
    html: `<div class="replate-leaflet-pin" style="background:${bgColor};border-color:${ringColor}">${escapeHtml(label)}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -14]
  })
}

async function fetchOsrmRoadCoords(points, signal) {
  if (!Array.isArray(points) || points.length < 2) return null
  const coordStr = points.map((p) => `${p.lng},${p.lat}`).join(';')
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
      { signal }
    )
    if (!res.ok) return null
    const data = await res.json()
    const coords = data?.routes?.[0]?.geometry?.coordinates
    if (!Array.isArray(coords) || coords.length < 2) return null
    return coords.map(([lng, lat]) => [lat, lng])
  } catch {
    return null
  }
}

function InteractiveLeafletMap({ origin, pickupStops, deliveryStops, viewMode, hindi }) {
  const t = (en, hi) => (hindi ? hi : en)
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const layerGroupRef = useRef(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      center: [origin?.lat || 28.5355, origin?.lng || 77.391],
      zoom: 12,
      scrollWheelZoom: true
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map)
    layerGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
      layerGroupRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const group = layerGroupRef.current
    if (!map || !group || !origin) return

    const controller = new AbortController()
    group.clearLayers()

    const showPickup = viewMode === 'combined' || viewMode === 'pickup'
    const showDelivery = (viewMode === 'combined' || viewMode === 'delivery') && deliveryStops.length > 0

    const boundsPts = []

    if (showPickup) {
      L.marker([origin.lat, origin.lng], {
        icon: makePinIcon('Hub', '#12412a')
      })
        .bindPopup(
          `<strong>🏠 ${escapeHtml(t('Starting Location', 'प्रारंभिक स्थान'))}</strong><br/>${escapeHtml(origin.address)}`
        )
        .addTo(group)
      boundsPts.push([origin.lat, origin.lng])

      pickupStops.forEach((s) => {
        const pinColor = s.urgency === 'High' ? '#c93b3b' : '#e67e22'
        L.marker([s.lat, s.lng], {
          icon: makePinIcon(`P${s.sequence}`, pinColor)
        })
          .bindPopup(
            `<strong>🟠 ${escapeHtml(t(`Pickup #${s.sequence}`, `पिकअप #${s.sequence}`))}: ${escapeHtml(s.foodName)}</strong><br/>` +
              `${escapeHtml(s.quantity)} ${escapeHtml(t('plates', 'प्लेट'))}<br/>` +
              `📍 ${escapeHtml(s.location)}<br/>` +
              (s.donorPhone ? `📞 ${escapeHtml(t('Donor', 'डोनर'))}: ${escapeHtml(s.donorPhone)}<br/>` : '') +
              `⏱️ ${escapeHtml(s.minutesSafeLeft)}m safe · +${escapeHtml(s.distanceFromPrevKm)} km`
          )
          .addTo(group)
        boundsPts.push([s.lat, s.lng])
      })
    }

    if (showDelivery) {
      const anchor = pickupStops[pickupStops.length - 1] || origin
      if (!showPickup && anchor) {
        L.marker([anchor.lat, anchor.lng], {
          icon: makePinIcon(pickupStops.length ? `P${pickupStops.length}` : 'Hub', '#e67e22')
        })
          .bindPopup(
            `<strong>🟠 ${escapeHtml(t('Last Pickup Point', 'अंतिम पिकअप स्थान'))}</strong><br/>${escapeHtml(anchor.location || anchor.address)}`
          )
          .addTo(group)
        boundsPts.push([anchor.lat, anchor.lng])
      }

      deliveryStops.forEach((d) => {
        L.marker([d.lat, d.lng], {
          icon: makePinIcon(`D${d.sequence}`, '#1f6b3f')
        })
          .bindPopup(
            `<strong>🟢 ${escapeHtml(t(`Delivery #${d.sequence}`, `डिलीवरी #${d.sequence}`))}: ${escapeHtml(d.ngoName)}</strong><br/>` +
              `📍 ${escapeHtml(d.location)}<br/>` +
              (d.ngoPhone ? `📞 ${escapeHtml(t('NGO', 'NGO'))}: ${escapeHtml(d.ngoPhone)}<br/>` : '') +
              `🍽️ ${escapeHtml(d.totalPlates)} ${escapeHtml(t('plates', 'प्लेट'))} (${escapeHtml((d.items || []).join(', '))})<br/>` +
              `📏 +${escapeHtml(d.distanceFromPrevKm)} km`
          )
          .addTo(group)
        boundsPts.push([d.lat, d.lng])
      })
    }

    if (boundsPts.length === 1) {
      map.setView(boundsPts[0], 13)
    } else if (boundsPts.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [36, 36], maxZoom: 14 })
    }

    const drawPolylines = async () => {
      if (showPickup && pickupStops.length > 0) {
        const pickupWaypoints = [
          { lat: origin.lat, lng: origin.lng },
          ...pickupStops.map((s) => ({ lat: s.lat, lng: s.lng }))
        ]
        const roadPts = await fetchOsrmRoadCoords(pickupWaypoints, controller.signal)
        if (controller.signal.aborted) return
        if (roadPts) {
          L.polyline(roadPts, { color: '#e67e22', weight: 5, opacity: 0.9 }).addTo(group)
        } else {
          L.polyline(
            pickupWaypoints.map((p) => [p.lat, p.lng]),
            { color: '#e67e22', weight: 4, dashArray: '8 6', opacity: 0.85 }
          ).addTo(group)
        }
      }

      if (showDelivery && deliveryStops.length > 0) {
        const anchor = pickupStops[pickupStops.length - 1] || origin
        const deliveryWaypoints = [
          { lat: anchor.lat, lng: anchor.lng },
          ...deliveryStops.map((d) => ({ lat: d.lat, lng: d.lng }))
        ]
        const roadPts = await fetchOsrmRoadCoords(deliveryWaypoints, controller.signal)
        if (controller.signal.aborted) return
        if (roadPts) {
          L.polyline(roadPts, { color: '#1f6b3f', weight: 5, opacity: 0.92 }).addTo(group)
        } else {
          L.polyline(
            deliveryWaypoints.map((p) => [p.lat, p.lng]),
            { color: '#1f6b3f', weight: 4, dashArray: '8 6', opacity: 0.88 }
          ).addTo(group)
        }
      }
    }

    drawPolylines()

    return () => {
      controller.abort()
    }
  }, [origin, pickupStops, deliveryStops, viewMode, hindi])

  return (
    <div className="route-live-map-wrap">
      <div ref={containerRef} className="route-leaflet-canvas" aria-label="Interactive Pickup and Delivery Route Map" />
      <div className="route-map-footer">
        <div className="route-legend">
          <span>🏠 {t('Start Hub', 'प्रारंभ')}</span>
          <span>🟠 {t('Common Pickup Route (P1, P2...)', 'पिकअप रूट (P1, P2...)')}</span>
          <span>🟢 {t('Common Delivery Route (D1, D2...)', 'डिलीवरी रूट (D1, D2...)')}</span>
        </div>
      </div>
    </div>
  )
}

function RouteMap({ language = 'en', profile }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const defaultOrigin =
    profile?.roleDetails?.serviceZone ||
    profile?.roleDetails?.ngoAddress ||
    profile?.city ||
    'GL Bajaj, Greater Noida'

  const donations = useDonations()
  const [originAddress, setOriginAddress] = useState(defaultOrigin)
  const [maxBatchSize, setMaxBatchSize] = useState('3')
  const [routeData, setRouteData] = useState(null)
  const [batchViewModes, setBatchViewModes] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const runOptimization = async () => {
    setLoading(true)
    setError('')
    const parsedBatch = Math.max(1, Math.min(10, Number(maxBatchSize) || 1))
    try {
      const res = await fetch(`${API_BASE}/api/optimize-route`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originAddress: originAddress.trim() || 'GL Bajaj, Greater Noida',
          maxBatchSize: parsedBatch
        })
      })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
      const data = await res.json()
      setRouteData(data)
    } catch {
      setError(
        t(
          `Could not connect to route optimizer at ${API_BASE}. Make sure the FastAPI server is running.`,
          `रूट ऑप्टिमाइज़र (${API_BASE}) से संपर्क नहीं हो सका।`
        )
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    runOptimization()
  }, [donations.length])

  const getMode = (batchNumber) => batchViewModes[batchNumber] || 'combined'
  const setMode = (batchNumber, mode) =>
    setBatchViewModes((prev) => ({ ...prev, [batchNumber]: mode }))

  return (
    <div className="extra-page">
      <div className="extra-page-head">
        <div>
          <h2>🗺️ {t('Multi-Stop Pickup & Delivery Route Map', 'पिकअप व डिलीवरी कॉमन रूट मानचित्र')}</h2>
          <p>
            {t(
              'Combines multiple Donor pickups into one common route, then plans a common NGO delivery route on live maps.',
              'कई डोनर पिकअप के लिए एक कॉमन रूट और उसके बाद सभी NGO डिलीवरी के लिए एक कॉमन रूट लाइव मैप पर दिखाता है।'
            )}
          </p>
        </div>
      </div>

      <section className="extra-panel">
        <form
          className="route-controls"
          onSubmit={(e) => {
            e.preventDefault()
            runOptimization()
          }}
        >
          <div className="route-field">
            <label htmlFor="route-origin">{t('Volunteer Starting Location', 'स्वयंसेवक का प्रारंभिक स्थान')}</label>
            <input
              id="route-origin"
              type="text"
              value={originAddress}
              onChange={(e) => setOriginAddress(e.target.value)}
              placeholder="e.g. Pari Chowk, Greater Noida / Sector 18, Noida"
            />
          </div>

          <div className="route-field route-field-sm">
            <label htmlFor="route-batch">{t('Orders per Trip', 'प्रति ट्रिप ऑर्डर')}</label>
            <input
              id="route-batch"
              type="number"
              min="1"
              max="10"
              placeholder="e.g. 1 or 3"
              value={maxBatchSize}
              onChange={(e) => setMaxBatchSize(e.target.value)}
            />
          </div>

          <button type="submit" disabled={loading}>
            {loading ? t('Optimizing...', 'गणना हो रही है...') : t('Update Common Routes →', 'कॉमन रूट अपडेट करें →')}
          </button>
        </form>

        {error && <p className="vol-error">{error}</p>}
      </section>

      {routeData && routeData.batches?.length === 0 && (
        <section className="extra-panel">
          <p className="donor-empty">
            {t(
              'No active non-expired pickups available to route right now. Create a food donation first!',
              'अभी रूट के लिए कोई सक्रिय सुरक्षित पिकअप उपलब्ध नहीं है। कृपया पहले भोजन दान जोड़ें।'
            )}
          </p>
        </section>
      )}

      {routeData?.batches?.map((batch) => {
        const deliveryStops = batch.deliveryStops || []
        const mode = getMode(batch.batchNumber)

        return (
          <section className="extra-panel route-batch-card" key={batch.batchNumber}>
            <div className="ngo-section-head">
              <div>
                <h3>
                  🚚 {t(`Trip Batch #${batch.batchNumber}`, `ट्रिप बैच #${batch.batchNumber}`)} · {batch.totalDistanceKm} km
                </h3>
                <div className="route-batch-metrics">
                  <span className="route-metric-pill is-pickup">
                    🟠 {t('Pickup', 'पिकअप')}: {batch.stops.length} {t('stops', 'स्टॉप')} · {batch.pickupDistanceKm ?? batch.totalDistanceKm} km
                  </span>
                  <span className="route-metric-pill is-delivery">
                    🟢 {t('Delivery', 'डिलीवरी')}: {deliveryStops.length} {t('NGO drops', 'NGO स्टॉप')} · {batch.deliveryDistanceKm ?? 0} km
                  </span>
                </div>
              </div>

              <a
                href={batch.combinedGoogleMapsUrl || batch.googleMapsUrl}
                target="_blank"
                rel="noreferrer"
                className="route-gmaps-btn"
              >
                🧭 {t('Full Combined Route in Google Maps ↗', 'Google Maps पर पूरा कॉमन रूट ↗')}
              </a>
            </div>

            <div className="route-mode-tabs" role="tablist" aria-label="Route View Filter">
              <button
                type="button"
                className={`route-mode-tab ${mode === 'combined' ? 'active' : ''}`}
                onClick={() => setMode(batch.batchNumber, 'combined')}
              >
                🗺️ {t('Full Trip (Pickup + Delivery)', 'पूरा रूट (पिकअप + डिलीवरी)')}
              </button>
              <button
                type="button"
                className={`route-mode-tab ${mode === 'pickup' ? 'active' : ''}`}
                onClick={() => setMode(batch.batchNumber, 'pickup')}
              >
                🟠 {t('Common Pickup Route', 'कॉमन पिकअप रूट')} ({batch.stops.length})
              </button>
              <button
                type="button"
                className={`route-mode-tab ${mode === 'delivery' ? 'active' : ''}`}
                onClick={() => setMode(batch.batchNumber, 'delivery')}
                disabled={deliveryStops.length === 0}
              >
                🟢 {t('Common Delivery Route', 'कॉमन डिलीवरी रूट')} ({deliveryStops.length})
              </button>
            </div>

            <div className="route-dual-layout">
              <InteractiveLeafletMap
                origin={routeData.origin}
                pickupStops={batch.stops}
                deliveryStops={deliveryStops}
                viewMode={mode}
                hindi={hindi}
              />

              <div className="route-phases-col">
                {/* PHASE 1: COMMON PICKUP ROUTE */}
                <div className="route-phase-box is-pickup">
                  <div className="route-phase-head">
                    <strong>🟠 {t('Phase 1: Common Pickup Route', 'चरण 1: कॉमन पिकअप रूट')}</strong>
                    {batch.pickupGoogleMapsUrl && (
                      <a href={batch.pickupGoogleMapsUrl} target="_blank" rel="noreferrer" className="vol-map-link">
                        {t('Pickup Directions ↗', 'पिकअप दिशा ↗')}
                      </a>
                    )}
                  </div>
                  <ol className="vol-route-list">
                    {batch.stops.map((stop) => (
                      <li key={stop.id}>
                        <span className="pin-pickup">P{stop.sequence}</span>
                        <div>
                          <strong>{stop.foodName}</strong> ({stop.quantity} {t('plates', 'प्लेट')})
                          <p className="food-meta">
                            📍 {stop.location} · +{stop.distanceFromPrevKm} km · ⏱️ {stop.minutesSafeLeft}m left
                            {stop.donorPhone && (
                              <>
                                {' · '}📞{' '}
                                <a href={`tel:${stop.donorPhone}`} className="vol-phone-link">
                                  {stop.donorPhone}
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                        <span className={`urgency-badge ${stop.urgency === 'High' ? 'urgency-high' : stop.urgency === 'Medium' ? 'urgency-mid' : 'urgency-ok'}`}>
                          {stop.urgency}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* PHASE 2: COMMON DELIVERY ROUTE */}
                <div className="route-phase-box is-delivery">
                  <div className="route-phase-head">
                    <strong>🟢 {t('Phase 2: Common Delivery Route', 'चरण 2: कॉमन डिलीवरी रूट')}</strong>
                    {deliveryStops.length > 0 && batch.deliveryGoogleMapsUrl && (
                      <a href={batch.deliveryGoogleMapsUrl} target="_blank" rel="noreferrer" className="vol-map-link">
                        {t('Delivery Directions ↗', 'डिलीवरी दिशा ↗')}
                      </a>
                    )}
                  </div>

                  {deliveryStops.length === 0 ? (
                    <p className="route-phase-empty">
                      {t(
                        'NGO delivery stops appear automatically once an NGO accepts or is matched to an order in this batch.',
                        'जैसे ही किसी NGO को ऑर्डर असाइन या स्वीकार होगा, डिलीवरी का कॉमन रूट यहाँ दिखेगा।'
                      )}
                    </p>
                  ) : (
                    <ol className="vol-route-list">
                      {deliveryStops.map((drop) => (
                        <li key={`${drop.sequence}-${drop.location}`}>
                          <span className="pin-delivery">D{drop.sequence}</span>
                          <div>
                            <strong>{drop.ngoName}</strong> ({drop.totalPlates} {t('plates', 'प्लेट')})
                            <p className="food-meta">
                              📍 {drop.location} · +{drop.distanceFromPrevKm} km
                              {drop.ngoPhone && (
                                <>
                                  {' · '}📞{' '}
                                  <a href={`tel:${drop.ngoPhone}`} className="vol-phone-link">
                                    {drop.ngoPhone}
                                  </a>
                                </>
                              )}
                            </p>
                            <p className="food-meta">🍱 {(drop.items || []).join(' · ')}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default RouteMap
