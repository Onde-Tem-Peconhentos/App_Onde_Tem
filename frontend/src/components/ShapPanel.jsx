// src/components/ShapPanel.jsx
import React, { useMemo, useState } from "react";
import {
  BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer,
  LineChart, Line, ReferenceLine, CartesianGrid,
} from "recharts";
import { getCovariavel } from "../data/variaveis";
import styles from "../pages/styles/Modelos.module.css";

// Mesmas cores das setas de sinal dos cards de variáveis (VariablesList).
const COR_POSITIVA = "#16a34a";
const COR_NEGATIVA = "#dc2626";
const COR_MISTA = "#94a3b8";

// |correlação| entre valor da variável e seu SHAP abaixo disso = sem
// direção clara (efeito não monotônico, ex.: faixa ótima de temperatura).
export const LIMIAR_DIRECAO = 0.2;

export function sinalShap(direcao) {
  if (direcao === null || direcao === undefined) return "misto";
  if (direcao > LIMIAR_DIRECAO) return "positivo";
  if (direcao < -LIMIAR_DIRECAO) return "negativo";
  return "misto";
}

function corSinal(sinal) {
  if (sinal === "positivo") return COR_POSITIVA;
  if (sinal === "negativo") return COR_NEGATIVA;
  return COR_MISTA;
}

function fmt(v, digits = 3) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Number(v).toPrecision(digits);
}

// Rótulo de eixo legível: toPrecision gera notação científica a partir de
// 100 (ex.: "1.4e+2"), então valores grandes viram inteiros com separador.
function fmtEixo(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString("pt-BR");
  return Number(n.toPrecision(2)).toLocaleString("pt-BR");
}

function descreverDirecao(sinal) {
  if (sinal === "positivo") return "valores mais altos da variável aumentam a incidência prevista";
  if (sinal === "negativo") return "valores mais altos da variável diminuem a incidência prevista";
  return "sem direção única — o efeito muda ao longo da faixa de valores (veja a curva)";
}

function ImportanciaTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className={styles.categoryChartTooltip}>
      <div className={styles.categoryChartTooltipHeader} style={{ color: d.cor }}>{d.label}</div>
      <div className={styles.categoryChartTooltipList}>
        |SHAP| médio: {fmt(d.mediaAbs)} casos/100 mil hab.
        <br />
        Direção: {descreverDirecao(d.sinal)}
      </div>
    </div>
  );
}

function DependenciaTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className={styles.categoryChartTooltip}>
      <div className={styles.categoryChartTooltipList}>
        Valor da variável ≈ {fmt(label, 4)}
        <br />
        SHAP médio: {fmt(d.shap)} ({d.n} observações)
      </div>
    </div>
  );
}

/**
 * Interpretação do XGBoost via SHAP (calculado no conjunto de teste):
 *  - importância global: |SHAP| médio por variável, colorido pela direção;
 *  - curva de dependência da variável escolhida: SHAP médio por faixa de
 *    valor da variável (acima de 0 = empurra a predição pra cima).
 */
export default function ShapPanel({ shap }) {
  const dados = useMemo(() => {
    if (!shap?.variaveis) return [];
    return Object.entries(shap.variaveis)
      .map(([nome, v]) => {
        const sinal = sinalShap(v.direcao);
        return {
          nome,
          label: getCovariavel(nome)?.sigla || nome,
          descricao: getCovariavel(nome)?.descricao,
          mediaAbs: v.media_abs,
          direcao: v.direcao,
          dependencia: v.dependencia || [],
          sinal,
          cor: corSinal(sinal),
        };
      })
      .sort((a, b) => b.mediaAbs - a.mediaAbs);
  }, [shap]);

  const [selecionada, setSelecionada] = useState(null);

  if (!dados.length) {
    return (
      <p className={styles.mapCaption}>
        Interpretação SHAP indisponível para esta execução (rode o pipeline
        de modelagem novamente para gerá-la).
      </p>
    );
  }

  const atual = dados.find((d) => d.nome === selecionada) || dados[0];
  const alturaBarras = Math.max(220, dados.length * 30);

  return (
    <div className={styles.shapPanel}>
      <p className={styles.mapCaption}>
        Cada predição do XGBoost é decomposta como <em>valor base</em> + soma das
        contribuições SHAP de cada variável. O valor base (média das predições
        no teste) é <strong>{fmt(shap.base_value, 4)}</strong> casos por 100 mil
        habitantes. As barras mostram quanto, em média, cada variável move a
        predição, na mesma unidade. Calculado sobre {shap.n_observacoes}{" "}
        observações do período de teste.
      </p>

      <div className={styles.shapLegenda}>
        <span><i style={{ background: COR_POSITIVA }} /> aumenta a incidência</span>
        <span><i style={{ background: COR_NEGATIVA }} /> diminui a incidência</span>
        <span><i style={{ background: COR_MISTA }} /> sem direção única</span>
      </div>

      <div className={styles.shapGrid}>
        <div className={styles.shapChartBox}>
          <h4 className={styles.shapChartTitle}>Importância (|SHAP| médio)</h4>
          <ResponsiveContainer width="100%" height={alturaBarras}>
            <BarChart data={dados} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
              <XAxis type="number" tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="label" width={96} tick={{ fontSize: 11 }} interval={0} />
              <Tooltip content={<ImportanciaTooltip />} cursor={{ fill: "#f1f5f9" }} />
              <Bar
                dataKey="mediaAbs"
                radius={[0, 4, 4, 0]}
                cursor="pointer"
                onClick={(entry) => setSelecionada(entry?.nome ?? entry?.payload?.nome)}
              >
                {dados.map((d) => (
                  <Cell
                    key={d.nome}
                    fill={d.cor}
                    fillOpacity={d.nome === atual.nome ? 1 : 0.55}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={styles.shapChartBox}>
          <h4 className={styles.shapChartTitle}>Dependência: {atual.label}</h4>
          <div className={styles.shapChips}>
            {dados.map((d) => (
              <button
                key={d.nome}
                type="button"
                className={d.nome === atual.nome ? styles.summaryTabActive : styles.summaryTab}
                onClick={() => setSelecionada(d.nome)}
              >
                {d.label}
              </button>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={atual.dependencia} margin={{ top: 8, right: 16, bottom: 20, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="x"
                type="number"
                domain={["dataMin", "dataMax"]}
                tick={{ fontSize: 11 }}
                tickFormatter={fmtEixo}
                label={{ value: `valor de ${atual.label}`, position: "insideBottom", offset: -12, fontSize: 11 }}
              />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtEixo} />
              <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" />
              <Tooltip content={<DependenciaTooltip />} />
              <Line type="monotone" dataKey="shap" stroke={atual.cor} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
          <p className={styles.mapCaption}>
            {atual.descricao ? <>É a {atual.descricao.replace(/\.$/, "")}. </> : null}
            Acima da linha tracejada, a variável empurra a predição para cima;
            abaixo, para baixo. Cada ponto é a média do SHAP numa faixa
            (decil) de valores da variável. Direção geral:{" "}
            {descreverDirecao(atual.sinal)}
            {atual.direcao !== null && atual.direcao !== undefined && <> (correlação {fmt(atual.direcao, 2)})</>}.
          </p>
        </div>
      </div>
    </div>
  );
}
