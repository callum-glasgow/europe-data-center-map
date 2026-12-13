"""Minimal, spec-compliant TopoJSON v1 quantized encoder compatible with topojson-client."""
from __future__ import annotations

from typing import Any
from shapely.geometry import Polygon, MultiPolygon, mapping


def _quantize_ring(
    coords: list[tuple[float, float]],
    min_x: float,
    min_y: float,
    scale_x: float,
    scale_y: float,
) -> list[list[int]]:
    pts: list[tuple[int, int]] = []
    for x, y in coords:
        qx = int(round((x - min_x) / scale_x)) if scale_x > 0 else 0
        qy = int(round((y - min_y) / scale_y)) if scale_y > 0 else 0
        if not pts or pts[-1] != (qx, qy):
            pts.append((qx, qy))
    if len(pts) < 4:
        return []
    if pts[0] != pts[-1]:
        pts.append(pts[0])
    # Delta encode
    deltas: list[list[int]] = [[pts[0][0], pts[0][1]]]
    for i in range(1, len(pts)):
        deltas.append([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]])
    return deltas


def encode_topojson(
    features: list[tuple[Any, dict[str, Any]]],
    object_name: str,
    quantization: int = 10000,
) -> dict[str, Any]:
    """
    Encode list of (shapely_geometry, properties) into a quantized TopoJSON v1 Topology.
    """
    valid: list[tuple[Any, dict[str, Any]]] = []
    min_x = float("inf")
    min_y = float("inf")
    max_x = float("-inf")
    max_y = float("-inf")

    for geom, props in features:
        if geom is None or geom.is_empty:
            continue
        bx0, by0, bx1, by1 = geom.bounds
        min_x = min(min_x, bx0)
        min_y = min(min_y, by0)
        max_x = max(max_x, bx1)
        max_y = max(max_y, by1)
        valid.append((geom, props))

    scale_x = (max_x - min_x) / quantization if max_x > min_x else 1.0
    scale_y = (max_y - min_y) / quantization if max_y > min_y else 1.0

    arcs: list[list[list[int]]] = []
    geometries: list[dict[str, Any]] = []

    def add_polygon_rings(poly: Polygon) -> list[list[int]] | None:
        ext = _quantize_ring(list(poly.exterior.coords), min_x, min_y, scale_x, scale_y)
        if not ext:
            return None
        poly_arcs: list[list[int]] = [[len(arcs)]]
        arcs.append(ext)
        for interior in poly.interiors:
            hole = _quantize_ring(list(interior.coords), min_x, min_y, scale_x, scale_y)
            if hole:
                poly_arcs.append([len(arcs)])
                arcs.append(hole)
        return poly_arcs

    for geom, props in valid:
        if isinstance(geom, Polygon):
            p_arcs = add_polygon_rings(geom)
            if p_arcs:
                geometries.append({"type": "Polygon", "properties": props, "arcs": p_arcs})
        elif isinstance(geom, MultiPolygon):
            mp_arcs: list[list[list[int]]] = []
            for poly in geom.geoms:
                p_arcs = add_polygon_rings(poly)
                if p_arcs:
                    mp_arcs.append(p_arcs)
            if mp_arcs:
                geometries.append({"type": "MultiPolygon", "properties": props, "arcs": mp_arcs})
        else:
            # Handle GeometryCollection by extracting polygons
            if hasattr(geom, "geoms"):
                mp_arcs = []
                for g in geom.geoms:
                    if isinstance(g, Polygon):
                        p_arcs = add_polygon_rings(g)
                        if p_arcs:
                            mp_arcs.append(p_arcs)
                if mp_arcs:
                    geometries.append({"type": "MultiPolygon", "properties": props, "arcs": mp_arcs})

    return {
        "type": "Topology",
        "transform": {
            "scale": [round(scale_x, 8), round(scale_y, 8)],
            "translate": [round(min_x, 6), round(min_y, 6)],
        },
        "objects": {
            object_name: {
                "type": "GeometryCollection",
                "geometries": geometries,
            }
        },
        "arcs": arcs,
    }
