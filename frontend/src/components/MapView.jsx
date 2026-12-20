import React from "react";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";

function icon(color) {
  return L.divIcon({
    className: "",
    html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.35)"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

const ICONS = {
  MBG: icon("#1f8a5b"),
  PANTI: icon("#2f6fd6"),
  TPS: icon("#d0642a"),
};

export default function MapView({ points }) {
  const center = [-7.6298, 111.5239];
  const all = [
    ...(points?.donors || []).map((p) => ({ ...p, _type: "MBG" })),
    ...(points?.recipients || []).map((p) => ({ ...p, _type: "PANTI" })),
    ...(points?.tps || []).map((p) => ({ ...p, _type: "TPS" })),
  ];
  return (
    <div className="map-box">
      <MapContainer center={center} zoom={13} style={{ height: "100%", width: "100%" }}>
        <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {all.map((p) => (
          <Marker key={`${p._type}-${p.id}`} position={[p.lat, p.lon]} icon={ICONS[p._type]}>
            <Popup>
              <b>{p.name}</b><br />
              Tipe: {p._type}
              {p._type === "PANTI" && (<><br />Kebutuhan: {p.need} porsi<br />Kapasitas: {p.capacity} porsi</>)}
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
