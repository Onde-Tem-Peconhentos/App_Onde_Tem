// src/components/PrevisaoMunicipio.jsx
import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import styles from "../pages/styles/Modelos.module.css";

const GeoPlot = lazy(() => import("./GeoPlot.jsx"));

function fmtInt(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Math.round(Number(v)).toLocaleString("pt-BR");
}

/** Incidência (/100 mil hab.) observada no período anterior, a partir da
 * contagem `casos_periodo_anterior` e da população. */
function incidenciaAnterior(p) {
  if (p.casos_periodo_anterior === null || p.casos_periodo_anterior === undefined || !p.populacao) return null;
  return (Number(p.casos_periodo_anterior) / Number(p.populacao)) * 100_000;
}

// Mínimo de casos previstos para concorrer pelo aumento de incidência: em
// municípios pequenos, 1–2 casos já produzem saltos enormes de incidência
// (/100 mil hab.). Os cortes usam os casos arredondados, como exibidos.
const MIN_CASOS_RANKING = 10;

const casosArredondados = (p) => Math.round(Number(p.casos_predito) || 0);

/** Grupo no ranking: 0 = ≥ MIN_CASOS_RANKING casos previstos (concorre por
 * Δ de incidência); 1 = de 1 a MIN_CASOS_RANKING−1 casos; 2 = sem casos
 * previstos (fica no fim, sem posição exibida). */
function grupoRanking(p) {
  const casos = casosArredondados(p);
  if (casos >= MIN_CASOS_RANKING) return 0;
  return casos > 0 ? 1 : 2;
}

/** Ordem do ranking (todos os municípios):
 *  - grupo 0: maior Δ de incidência → mais casos previstos → maior população;
 *  - grupos 1 e 2: mais casos previstos → maior população. */
function compararRanking(a, b) {
  const desc = (x, y) => (y ?? -Infinity) - (x ?? -Infinity);
  return (
    a.grupo - b.grupo
    || (a.grupo === 0 ? desc(a.delta_inc, b.delta_inc) : 0)
    || desc(a.casos_predito, b.casos_predito)
    || desc(a.populacao, b.populacao)
  );
}

function fmtInc(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Seção "Previsão (fora da amostra)": busca de município por nome, big
 * numbers (população, casos observados no período imediatamente anterior,
 * previsão de casos, incidência prevista, ranking por aumento de incidência
 * em relação ao período anterior entre todos os municípios) e o mapa de
 * previsão — tudo a partir do GeoJSON de
 * forecast (geojson_forecast).
 *
 * `forecastPeriodo`: rótulo do período PREVISTO. `periodoAnterior`: rótulo
 * do período imediatamente anterior a ele (o último com casos observados,
 * cuja contagem vem em `casos_periodo_anterior`). `nomeUnidade`: "mês",
 * "trimestre", "semestre" ou "ano".
 */
export default function PrevisaoMunicipio({ data, forecastPeriodo, periodoAnterior, nomeUnidade = "período" }) {
  const [busca, setBusca] = useState("");
  const [listaAberta, setListaAberta] = useState(false);
  const [selecionadoCodigo, setSelecionadoCodigo] = useState(null);

  // Todos os municípios, na ordem do ranking (Δ = incidência prevista −
  // incidência observada no período anterior, ambas /100 mil hab.; ver
  // grupoRanking/compararRanking).
  const ranking = useMemo(() => {
    if (!data?.features) return [];
    return [...data.features]
      .map((f) => f.properties)
      .filter((p) => p && p.municipio)
      .map((p) => {
        const incAnterior = incidenciaAnterior(p);
        const delta = incAnterior === null || p.casos_inc_pred === null || p.casos_inc_pred === undefined
          ? null
          : Number(p.casos_inc_pred) - incAnterior;
        return { ...p, delta_inc: delta, grupo: grupoRanking(p) };
      })
      .sort(compararRanking);
  }, [data]);

  // Seleciona automaticamente o 1º do ranking assim que os dados chegam
  // (e ainda não há seleção).
  useEffect(() => {
    if (ranking.length > 0 && selecionadoCodigo === null) {
      setSelecionadoCodigo(ranking[0].codigo);
    }
  }, [ranking, selecionadoCodigo]);

  const resultadosBusca = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return ranking.slice(0, 8);
    return ranking.filter((p) => p.municipio.toLowerCase().includes(termo)).slice(0, 8);
  }, [busca, ranking]);

  const rankIndex = ranking.findIndex((p) => p.codigo === selecionadoCodigo);
  const selecionado = rankIndex >= 0 ? ranking[rankIndex] : null;
  // Sem casos previstos: fica no fim da lista, mas sem posição exibida.
  const rank = selecionado && selecionado.grupo !== 2 ? `${rankIndex + 1}º` : "-º";

  const escolher = (p) => {
    setSelecionadoCodigo(p.codigo);
    setBusca("");
    setListaAberta(false);
  };

  if (!data) {
    return (
      <section className={styles.previsaoSection}>
        <h2 className={styles.modelTitle} style={{ marginBottom: 6 }}>Previsão (fora da amostra)</h2>
        <p className={styles.mapCaption}>Carregando previsão...</p>
      </section>
    );
  }

  return (
    <section className={styles.previsaoSection}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <h2 className={styles.modelTitle} style={{ marginBottom: 6 }}>Previsão (fora da amostra)</h2>
        <span className={styles.periodoInfoLabel} style={{ color: "#3b82f6" }}>
          Período: <strong style={{ color: "#1d4ed8" }}>{forecastPeriodo}</strong>
        </span>
      </div>
      {/* Aviso sobre o período previsto: os modelos preveem sempre o
          período seguinte ao último consolidado no SINAN. */}
      <div className={styles.avisoPrevisao} role="note">
        <p>
          A previsão é para <strong>{forecastPeriodo}</strong>, o período seguinte ao
          último consolidado no SINAN{periodoAnterior ? <> (<strong>{periodoAnterior}</strong>)</> : null}.
        </p>
        <p>
          Consolidado = já disponível nos dados do SINAN. Mesmo depois que o
          período termina, notificações chegam com atraso, então os números
          mais recentes podem estar incompletos.
        </p>
      </div>

      <div className={styles.buscaMunicipioWrapper}>
        <input
          type="text"
          className={styles.buscaMunicipioInput}
          placeholder="Buscar município pelo nome..."
          value={busca}
          onChange={(e) => { setBusca(e.target.value); setListaAberta(true); }}
          onFocus={() => setListaAberta(true)}
          onBlur={() => setTimeout(() => setListaAberta(false), 120)}
        />
        {listaAberta && resultadosBusca.length > 0 && (
          <ul className={styles.buscaMunicipioLista}>
            {resultadosBusca.map((p) => (
              <li
                key={p.codigo}
                className={styles.buscaMunicipioItem}
                onMouseDown={() => escolher(p)}
              >
                {p.municipio}
              </li>
            ))}
          </ul>
        )}
      </div>

      {selecionado && (
        <div className={styles.bigNumbersGrid}>
          <div className={styles.bigNumberCard}>
            <span className={styles.bigNumberLabel}>Município</span>
            <strong className={styles.bigNumberValueText}>{selecionado.municipio}</strong>
          </div>
          <div className={styles.bigNumberCard}>
            <span className={styles.bigNumberLabel}>População</span>
            <strong className={styles.bigNumberValue}>{fmtInt(selecionado.populacao)}</strong>
          </div>
          <div className={styles.bigNumberCard}>
            <span className={styles.bigNumberLabel}>Casos no {nomeUnidade} anterior</span>
            <strong className={styles.bigNumberValue}>{fmtInt(selecionado.casos_periodo_anterior)}</strong>
            {periodoAnterior && <span className={styles.bigNumberValueSub}>{periodoAnterior} (observado)</span>}
          </div>
          <div className={styles.bigNumberCard}>
            <span className={styles.bigNumberLabel}>Previsão (casos)</span>
            <strong className={styles.bigNumberValue}>{fmtInt(selecionado.casos_predito)}</strong>
            {forecastPeriodo && <span className={styles.bigNumberValueSub}>{forecastPeriodo}</span>}
          </div>
          <div className={styles.bigNumberCard}>
            <span className={styles.bigNumberLabel}>Incidência prevista (/100k hab.)</span>
            <strong className={styles.bigNumberValue}>{fmtInc(selecionado.casos_inc_pred)}</strong>
          </div>
          <div className={`${styles.bigNumberCard} ${styles.bigNumberCardHighlight}`}>
            <span className={styles.bigNumberLabel}>Rank por aumento da incidência</span>
            <strong className={styles.bigNumberValue}>{rank} <span className={styles.bigNumberValueSub}>de {ranking.length}</span></strong>
          </div>
        </div>
      )}

      <div className={styles.residuoMapWrapper} style={{ marginTop: 20 }}>
        <Suspense fallback={<div className={styles.mapPlaceholder}>Carregando mapa de previsão...</div>}>
          <GeoPlot data={data} target="previsao" title="Previsão" height="480px" />
        </Suspense>
      </div>
    </section>
  );
}
