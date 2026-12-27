import L from "leaflet";

// Leaflet's zoom buttons speak English through the browser's `title` bubble; these speak Indonesian through `data-tip`.
export function addZoom(map: L.Map, position: L.ControlPosition) {
  const zoom = L.control.zoom({ position, zoomInTitle: "Perbesar peta", zoomOutTitle: "Perkecil peta" }).addTo(map);
  for (const button of zoom.getContainer()?.querySelectorAll("a") ?? []) {
    button.dataset.tip = button.title;
    button.dataset.tipSide = "right";
    button.removeAttribute("title");
  }
}

// Leaflet ends a zoom animation from a timer that `remove()` does not clear, so leaving the page within 250 ms of a
// zoom threw an error. The flag makes that timer a no-op.
export function removeMap(map: L.Map) {
  (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
  map.remove();
}
