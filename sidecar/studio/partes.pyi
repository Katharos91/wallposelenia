"""Definición de tipos pública para el módulo compilado de Mirada (`partes.cp311-win_amd64.pyd`)."""
from typing import Any

ENTRADA: int
MEDIA: list[float]
DESV: list[float]
CANAL: dict[str, int]

def segmentar_partes(
    img_rgb: Any,
    modelo_path: str,
    umbral: float = 0.5,
    piel_olvidada: bool = True,
) -> dict[str, Any]: ...
