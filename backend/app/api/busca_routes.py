from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.dependencies import iniciar_session
from app.api.services.busca_cidades import (
    ORS_API_KEY,
    buscar_postos_com_expansao,
    tempo_roteavel,
    avaliar_alerta_deslocamento_carro,
    LIMITE_ALERTA_CARRO_MIN,
    buscar_postos_por_cidades_e_soro,
    calcular_cidades_proximas,
    calcular_distancias_postos_em_blocos,
    geocodificar_origem,
    modo_para_ors,
    reverse_geocodificar_origem,
)

busca_router = APIRouter(prefix="/busca", tags=["busca"])


@busca_router.get("/reverse-geocode")
async def reverse_geocode(
    latitude: float = Query(...),
    longitude: float = Query(...),
):
    try:
        return reverse_geocodificar_origem(latitude=latitude, longitude=longitude, api_key=ORS_API_KEY)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        print(f"Erro no reverse geocode: {e}")
        raise HTTPException(status_code=500, detail="Erro interno ao obter endereço por coordenadas.")


@busca_router.get("/postos")
async def buscar_postos(
    endereco: Optional[str] = Query(None),
    numero: Optional[str] = Query(None),
    bairro: Optional[str] = Query(None),
    cep: Optional[str] = Query(None),
    municipio: Optional[str] = Query(None),
    latitude: Optional[float] = Query(None),
    longitude: Optional[float] = Query(None),
    animal: str = Query(...),
    modo: str = Query("carro"),
    limite: int = Query(10, ge=1, le=50),
    session: Session = Depends(iniciar_session),
):
    try:
        if latitude is not None and longitude is not None:
            origem_coords = (float(latitude), float(longitude))
            endereco_origem = None
            endereco_busca = "Localizacao atual do usuario"
        elif cep:
            tipo_entrada = "cep"
            entrada = cep
            origem_coords, endereco_origem, endereco_busca = geocodificar_origem(
                tipo_entrada,
                entrada,
                ORS_API_KEY,
            )
        else:
            if not municipio:
                raise ValueError("Selecione o município ou use sua localização atual.")

            tipo_entrada = "endereco"
            partes = [
                endereco or "",
                numero or "",
                bairro or "",
                municipio or "",
                "SP",
                "Brasil",
            ]
            entrada = ", ".join([p for p in partes if p]).strip()
            origem_coords, endereco_origem, endereco_busca = geocodificar_origem(
                tipo_entrada,
                entrada,
                ORS_API_KEY,
            )

        # A decisão de alerta considera SEMPRE o tempo de CARRO,
        # mesmo se a pessoa selecionar outro modo para consultar o trajeto.
        cidades_proximas, resultados_carro = buscar_postos_com_expansao(
            session=session, animal=animal, origem_coords=origem_coords,
            modo_ors="driving-car", api_key=ORS_API_KEY,
            limite=limite, cidades_por_rodada=20,
        )
        origem_resposta = {
            "lat": origem_coords[0], "lon": origem_coords[1],
            "endereco": endereco_busca, "cep_info": endereco_origem,
        }
        if not cidades_proximas:
            return {
                "origem": origem_resposta, "cidades_consideradas": [], "top": [],
                "erro": "Nenhum posto cadastrado com o soro indicado foi encontrado. "
                        "Procure atendimento médico imediatamente na unidade de urgência mais próxima.",
            }
        resultados_carro = [r for r in resultados_carro
                            if tempo_roteavel(r.get("tempo_min"))]
        if not resultados_carro:
            return {
                "origem": origem_resposta, "cidades_consideradas": cidades_proximas,
                "top": [],
                "erro": "Não foi possível obter uma rota válida até um posto com o soro indicado. "
                        "Procure atendimento médico imediatamente na unidade de urgência mais próxima.",
            }

        # O menor tempo estimado de carro para um posto com soro define o aviso.
        estado = avaliar_alerta_deslocamento_carro(resultados_carro)
        melhor_carro = min(resultados_carro, key=lambda r: r["tempo_min"])
        modo_solicitado = modo_para_ors(modo)
        tempos_carro = {r["id"]: r["tempo_min"] for r in resultados_carro}

        if modo_solicitado == "driving-car":
            resultados_exibicao = resultados_carro
        else:
            # A ordenação de cidades e a triagem de 50 min foram por carro;
            # para exibir caminhada/bicicleta, recalcula as MESMAS unidades.
            postos_soro = buscar_postos_por_cidades_e_soro(
                session=session, animal=animal, cidades_proximas=cidades_proximas,
            )
            ids_com_carro = set(tempos_carro)
            postos_modo = [p for p in postos_soro if p.id in ids_com_carro]
            resultados_exibicao = calcular_distancias_postos_em_blocos(
                postos=postos_modo, origem_coords=origem_coords,
                modo_ors=modo_solicitado, api_key=ORS_API_KEY,
            )
            resultados_exibicao = [r for r in resultados_exibicao
                                   if tempo_roteavel(r.get("tempo_min"))]

        top = sorted(resultados_exibicao, key=lambda r: r["tempo_min"])[:limite]
        for posto in top:
            posto["possui_soro_indicado"] = True
            posto["tempo_min_carro"] = tempos_carro.get(posto["id"])
            posto["alerta_deslocamento"] = (
                posto["tempo_min_carro"] is not None
                and posto["tempo_min_carro"] > LIMITE_ALERTA_CARRO_MIN
            )

        alerta = None
        if estado["alerta_deslocamento"]:
            alerta = (
                "O posto com o soro indicado mais rápido encontrado está a mais "
                "de 50 minutos de carro. Procure atendimento médico imediatamente "
                "na unidade de urgência mais próxima. Ela poderá realizar a avaliação "
                "inicial e providenciar encaminhamento; não há garantia de disponibilidade "
                "do soro nessa unidade. Em emergências, ligue 192 (SAMU)."
            )

        if modo_solicitado != "driving-car" and not top:
            # Não descarta a referência de soroterapia se o modo escolhido
            # não tiver rotas válidas; conserva os tempos verificados de carro.
            top = sorted(resultados_carro, key=lambda r: r["tempo_min"])[:limite]
            for posto in top:
                posto["possui_soro_indicado"] = True
                posto["tempo_min_carro"] = posto["tempo_min"]
                posto["alerta_deslocamento"] = posto["tempo_min"] > LIMITE_ALERTA_CARRO_MIN
            modo_solicitado = "driving-car"

        return {
            "origem": origem_resposta,
            "cidades_consideradas": cidades_proximas,
            "top": top,
            "modo_roteamento_exibido": modo_solicitado,
            "alerta": alerta,
            "alerta_deslocamento": estado["alerta_deslocamento"],
            "limite_alerta_carro_min": LIMITE_ALERTA_CARRO_MIN,
            "tempo_carro_mais_proximo_min": estado["tempo_carro_mais_proximo_min"],
            "posto_com_soro_mais_proximo_carro": {
                "id": melhor_carro["id"],
                "ubs": melhor_carro.get("ubs"),
                "municipio": melhor_carro.get("municipio"),
                "tempo_min_carro": melhor_carro["tempo_min"],
            },
        }

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        print(f"Erro na busca: {e}")
        raise HTTPException(status_code=500, detail="Erro interno na busca.")