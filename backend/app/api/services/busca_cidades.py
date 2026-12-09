from __future__ import annotations

import os
import time
import unicodedata
from functools import lru_cache
from typing import Optional

import numpy as np
import pandas as pd
import requests
from scipy.sparse.csgraph import dijkstra
from shapely.geometry import shape
from sqlalchemy import or_
from sqlalchemy.orm import Session

from db.models import Posto

ORS_API_KEY = os.getenv("ORS_API_KEY")
MAX_DESTINOS = 40
SLEEP_TIME = 0.5

MATRIZ_URL = "https://raw.githubusercontent.com/juliabu3no/Projeto-IC/refs/heads/main/Dados/matriz_dist_cidades.csv"
GEOJSON_SP_URL = "https://raw.githubusercontent.com/juliabu3no/Projeto-IC/refs/heads/main/Dados/geojson_sp.json"


def normalizar(texto: str) -> str:
    if not texto:
        return ""
    return (
        unicodedata.normalize("NFKD", str(texto))
        .encode("ASCII", "ignore")
        .decode("utf-8")
        .lower()
        .strip()
    )


def identificar_colunas_soro(animal: str) -> tuple[str, ...]:
    a = normalizar(animal)

    if "marrom" in a or "loxoscel" in a:
        return ("loxoscelico",)
    if "armadeira" in a or "foneutr" in a:
        return ("foneutrico",)
    if "surucucu" in a or "laquet" in a:
        return ("laquetico",)

    mapa = {
        "jararaca": "botropico",
        "botropico": "botropico",
        "cascavel": "crotalico",
        "crotalico": "crotalico",
        "coral": "elapidico",
        "elapidico": "elapidico",
        "escorpiao": "escorpionico",
        "escorpionico": "escorpionico",
        "taturana": "lonomico",
        "lonomia": "lonomico",
        "lagarta": "lonomico",
        "lonomico": "lonomico",
    }

    if a in ("aranha", "aracnidico") or "aranh" in a or "aracn" in a:
        return ("loxoscelico", "foneutrico")

    if a in mapa:
        return (mapa[a],)

    regras = (
        (("jarar", "botrop"), "botropico"),
        (("cascav", "crotal"), "crotalico"),
        (("coral", "elap"), "elapidico"),
        (("escorp",), "escorpionico"),
        (("lagart", "lonom", "tatur"), "lonomico"),
    )
    for palavras, coluna in regras:
        if any(palavra in a for palavra in palavras):
            return (coluna,)

    return ()

def modo_para_ors(modo: str) -> str:
    m = normalizar(modo)
    if m in ["carro", "driving"]:
        return "driving-car"
    if m in ["caminhando", "a pe", "ape", "walking", "pe"]:
        return "foot-walking"
    if m in ["bicicleta", "bike", "cycling"]:
        return "cycling-regular"
    return "driving-car"


def buscar_endereco_por_cep(cep: str) -> dict:
    cep = "".join(filter(str.isdigit, cep))
    if len(cep) != 8:
        raise ValueError("CEP inválido.")

    url = f"https://viacep.com.br/ws/{cep}/json/"
    r = requests.get(url, timeout=10)
    r.raise_for_status()
    data = r.json()

    if data.get("erro"):
        raise ValueError("CEP não encontrado.")

    return {
        "street": data.get("logradouro", ""),
        "district": data.get("bairro", ""),
        "city": data.get("localidade", ""),
        "uf": data.get("uf", ""),
        "cep": cep,
    }


def geocodificar_origem(
    tipo_entrada: str,
    entrada: str,
    api_key: str,
) -> tuple[tuple[float, float], Optional[dict], str]:
    if not api_key:
        raise ValueError("ORS_API_KEY não configurada.")

    if tipo_entrada == "cep":
        endereco_completo = buscar_endereco_por_cep(entrada)
        partes = [
            endereco_completo.get("street", ""),
            endereco_completo.get("district", ""),
            endereco_completo.get("city", ""),
            endereco_completo.get("uf", ""),
            f"CEP {endereco_completo.get('cep', '')}",
            "Brasil",
        ]
        endereco_busca = ", ".join([p for p in partes if p])

    elif tipo_entrada == "endereco":
        endereco_busca = entrada.strip()
        endereco_completo = None
        if not endereco_busca:
            raise ValueError("Endereço vazio.")
    else:
        raise ValueError("Tipo de entrada inválido.")

    url = "https://api.openrouteservice.org/geocode/search"
    params = {
        "api_key": api_key,
        "text": endereco_busca,
        "boundary.country": "BR",
        "size": 5,
    }

    response = requests.get(url, params=params, timeout=15)
    response.raise_for_status()
    data = response.json()

    features = data.get("features") or []
    if not features:
        raise ValueError("Local não encontrado.")

    coords = features[0]["geometry"]["coordinates"]
    return (float(coords[1]), float(coords[0])), endereco_completo, endereco_busca


def reverse_geocodificar_origem(
    latitude: float,
    longitude: float,
    api_key: str,
) -> dict:
    nominatim_data = {}
    ors_data = {}

    try:
        nominatim_url = "https://nominatim.openstreetmap.org/reverse"
        nominatim_params = {
            "format": "jsonv2",
            "lat": latitude,
            "lon": longitude,
            "addressdetails": 1,
            "zoom": 18,
            "accept-language": "pt-BR",
        }
        nominatim_headers = {"User-Agent": "App_Onde_Tem/1.0"}

        nominatim_response = requests.get(
            nominatim_url,
            params=nominatim_params,
            headers=nominatim_headers,
            timeout=15,
        )
        nominatim_response.raise_for_status()
        address = (nominatim_response.json() or {}).get("address") or {}

        nominatim_data = {
            "endereco": address.get("road") or address.get("pedestrian") or address.get("path") or "",
            "numero": address.get("house_number") or "",
            "bairro": address.get("suburb") or address.get("neighbourhood") or address.get("quarter") or "",
            "municipio": address.get("city") or address.get("town") or address.get("village") or address.get("municipality") or "",
            "cep": address.get("postcode") or "",
        }
    except Exception:
        nominatim_data = {}

    if api_key:
        try:
            ors_url = "https://api.openrouteservice.org/geocode/reverse"
            ors_params = {
                "api_key": api_key,
                "point.lon": longitude,
                "point.lat": latitude,
                "size": 1,
            }

            ors_response = requests.get(ors_url, params=ors_params, timeout=15)
            ors_response.raise_for_status()
            features = (ors_response.json() or {}).get("features") or []
            properties = features[0].get("properties") if features else {}

            ors_data = {
                "endereco": properties.get("street") or properties.get("name") or "",
                "numero": properties.get("housenumber") or "",
                "bairro": properties.get("neighbourhood") or properties.get("borough") or "",
                "municipio": properties.get("locality") or properties.get("county") or "",
                "cep": properties.get("postalcode") or "",
            }
        except Exception:
            ors_data = {}

    merged = {
        "endereco": nominatim_data.get("endereco") or ors_data.get("endereco") or "",
        "numero": nominatim_data.get("numero") or ors_data.get("numero") or "",
        "bairro": nominatim_data.get("bairro") or ors_data.get("bairro") or "",
        "municipio": nominatim_data.get("municipio") or ors_data.get("municipio") or "",
        "cep": nominatim_data.get("cep") or ors_data.get("cep") or "",
    }

    if not any(merged.values()):
        raise ValueError("Não foi possível localizar um endereço para as coordenadas informadas.")

    return merged


@lru_cache(maxsize=1)
def carregar_malha_cidades():
    df_matriz = pd.read_csv(MATRIZ_URL, index_col=0)
    cidades = df_matriz.index.tolist()
    matriz = df_matriz.values

    geojson = requests.get(GEOJSON_SP_URL, timeout=20).json()

    coordenadas = []
    for feature in geojson["features"]:
        centroide = shape(feature["geometry"]).centroid
        coordenadas.append((centroide.y, centroide.x))

    return cidades, matriz, coordenadas


def calcular_cidades_proximas(origem_coords: tuple[float, float], top_n: int = 25) -> list[str]:
    cidades, matriz, coordenadas = carregar_malha_cidades()

    lat_origem, lon_origem = origem_coords

    dist_cidades = [
        np.linalg.norm(np.subtract((lat_origem, lon_origem), (lat, lon)))
        for lat, lon in coordenadas
    ]

    cidade_origem = cidades[int(np.argmin(dist_cidades))]

    cidades_normalizadas = [normalizar(c) for c in cidades]
    origem_idx = cidades_normalizadas.index(normalizar(cidade_origem))

    distancias, _ = dijkstra(
        matriz,
        directed=False,
        indices=origem_idx,
        return_predecessors=True,
    )

    resultado = pd.DataFrame({
        "Cidade": cidades,
        "Distancia": distancias,
    }).sort_values(by="Distancia")

    return resultado["Cidade"].head(top_n).tolist()


def buscar_postos_por_cidades_e_soro(
    session: Session,
    animal: str,
    cidades_proximas: list[str],
) -> list[Posto]:
    colunas_soro = identificar_colunas_soro(animal)
    if not colunas_soro:
        raise ValueError(f"Soro para '{animal}' não mapeado no banco atual.")

    cidades_norm = {normalizar(c) for c in cidades_proximas}

    postos = session.query(Posto).filter(Posto.tem_soro == 1, or_(*(getattr(Posto, c) == 1 for c in colunas_soro))).all()

    filtrados = []
    for p in postos:
        municipio = p.municipio_nome or ""
        if normalizar(municipio) in cidades_norm:
            if p.latitude is not None and p.longitude is not None:
                filtrados.append(p)

    return filtrados


def calcular_distancias_postos_em_blocos(
    postos: list[Posto],
    origem_coords: tuple[float, float],
    modo_ors: str,
    api_key: str,
) -> list[dict]:
    if not postos:
        return []

    lat_origem, lon_origem = origem_coords
    resultados = []

    for i in range(0, len(postos), MAX_DESTINOS):
        bloco = postos[i:i + MAX_DESTINOS]

        locations = [[float(lon_origem), float(lat_origem)]]
        for p in bloco:
            locations.append([float(p.longitude), float(p.latitude)])

        url = f"https://api.openrouteservice.org/v2/matrix/{modo_ors}"
        headers = {"Authorization": api_key, "Content-Type": "application/json"}
        payload = {
            "locations": locations,
            "metrics": ["distance", "duration"],
            "units": "km",
            "sources": [0],
            "destinations": list(range(1, len(locations))),
        }

        response = requests.post(url, headers=headers, json=payload, timeout=30)
        response.raise_for_status()
        data = response.json()

        distancias = (data.get("distances") or [[None]])[0]
        duracoes = (data.get("durations") or [[None]])[0]

        for posto, dist_km, dur_s in zip(bloco, distancias, duracoes):
            if dist_km is None:
                continue

            resultados.append({
                "id": posto.id,
                "ubs": posto.ubs,
                "endereco": posto.endereco,
                "municipio": posto.municipio_nome,
                "telefone": posto.telefone,
                "tipo_soro": posto.tipo_soro,
                "aberto_24h": posto.aberto_24h,
                "latitude": float(posto.latitude),
                "longitude": float(posto.longitude),
                "distancia_km": round(float(dist_km), 2),
                "tempo_min": round(float(dur_s) / 60, 1) if dur_s is not None else None,
            })

        time.sleep(SLEEP_TIME)

    return resultados


def buscar_postos_com_expansao(
    session: Session,
    animal: str,
    origem_coords: tuple[float, float],
    modo_ors: str,
    api_key: str,
    limite: int = 10,
    cidades_por_rodada: int = 20,
) -> tuple[list[str], list[dict]]:
    """Pesquisa em lotes de cidades elegíveis, ordenadas por Dijkstra.

    Somente cidades com ao menos um posto ativo, com o soro indicado
    e coordenadas válidas contam para o lote inicial de dez cidades.
    Amplia a busca se houver menos rotas válidas que o limite pedido.
    """
    if limite < 1 or cidades_por_rodada < 1:
        raise ValueError("Limite e quantidade de cidades devem ser positivos.")

    # Mantém o algoritmo de Dijkstra e a matriz já utilizados no projeto.
    # top_n grande significa considerar todas as cidades ordenadas.
    cidades_ordenadas = calcular_cidades_proximas(origem_coords, top_n=9999)

    # Consulta todos os postos elegíveis uma vez, evitando novas consultas
    # ao PostgreSQL a cada rodada de expansão.
    postos_elegiveis = buscar_postos_por_cidades_e_soro(
        session=session, animal=animal, cidades_proximas=cidades_ordenadas,
    )
    if not postos_elegiveis:
        return [], []

    municipios_com_postos = {
        normalizar(p.municipio_nome or "") for p in postos_elegiveis
    }
    cidades_elegiveis = [
        cidade for cidade in cidades_ordenadas
        if normalizar(cidade) in municipios_com_postos
    ]

    cidades_consideradas = []
    resultados = []
    ids_consultados = set()

    for inicio in range(0, len(cidades_elegiveis), cidades_por_rodada):
        lote = cidades_elegiveis[inicio:inicio + cidades_por_rodada]
        cidades_consideradas.extend(lote)
        nomes_lote = {normalizar(cidade) for cidade in lote}

        novos_postos = [
            posto for posto in postos_elegiveis
            if normalizar(posto.municipio_nome or "") in nomes_lote
            and posto.id not in ids_consultados
        ]
        ids_consultados.update(posto.id for posto in novos_postos)

        if novos_postos:
            resultados.extend(
                calcular_distancias_postos_em_blocos(
                    postos=novos_postos,
                    origem_coords=origem_coords,
                    modo_ors=modo_ors,
                    api_key=api_key,
                )
            )

        # Só rotas com duração válida contam para encerrar o lote.
        # Se o menor tempo de CARRO ainda exceder 50 min, amplia até o fim
        # dos municípios elegíveis para evitar um falso alerta precoce.
        validos = [r for r in resultados if tempo_roteavel(r.get("tempo_min"))]
        if len(validos) >= limite:
            if modo_ors != "driving-car" or any(r["tempo_min"] <= LIMITE_ALERTA_CARRO_MIN
                                               for r in validos):
                break

    return cidades_consideradas, resultados


# ETAPA 1: aviso informativo de deslocamento de carro; não é protocolo clínico.
LIMITE_ALERTA_CARRO_MIN = 50.0


def tempo_roteavel(valor) -> bool:
    """Aceita apenas durações numéricas, finitas e não negativas."""
    import math
    return (isinstance(valor, (int, float)) and not isinstance(valor, bool)
            and math.isfinite(valor) and valor >= 0)


def avaliar_alerta_deslocamento_carro(
    resultados: list[dict], limite_min: float = LIMITE_ALERTA_CARRO_MIN,
) -> dict:
    """Compara o MENOR tempo de carro encontrado com o limite de alerta.

    O alerta não remove postos nem muda o tipo de atendimento apresentado.
    """
    tempos = [r["tempo_min"] for r in resultados
              if tempo_roteavel(r.get("tempo_min"))]
    melhor = min(tempos) if tempos else None
    aviso = melhor is not None and melhor > limite_min
    return {"alerta_deslocamento": aviso,
            "tempo_carro_mais_proximo_min": melhor,
            "limite_alerta_carro_min": limite_min}
