// src/utils/periodo.js

const MESES_ABREV = [
  "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
  "Jul", "Ago", "Set", "Out", "Nov", "Dez"
];

/**
 * Formata um identificador de período de acordo com a cadência
 * (tipo_periodo): "Mês" → AAAAMM, "Trimestre" → AAAAT, "Semestre" → AAAAS,
 * "Ano" → AAAA — mesmos formatos usados por ajuste_modelos_unificado.py no
 * backend.
 */
export function formatPeriodo(valor, tipoPeriodo) {
  if (valor === null || valor === undefined || valor === "") return "—";

  const str = String(valor);

  switch (tipoPeriodo) {
    case "Mês": {
      const ano = str.slice(0, 4);
      const mes = Number(str.slice(4, 6));
      return `${MESES_ABREV[mes - 1] ?? mes}/${ano}`;
    }
    case "Trimestre": {
      const ano = str.slice(0, 4);
      const trimestre = str.slice(4);
      return `${trimestre}º Trim/${ano}`;
    }
    case "Semestre": {
      const ano = str.slice(0, 4);
      const semestre = str.slice(4);
      return `${semestre}º Sem/${ano}`;
    }
    case "Ano":
    default:
      return str;
  }
}

/**
 * Próximo identificador de período no mesmo formato de `formatPeriodo`
 * (espelha `next_period` de ajuste_modelos_unificado.py). Os modelos
 * aprendem a prever o período SEGUINTE (`y_next`) a partir das variáveis
 * do período atual — então o forecast persistido em `forecast_month` usa as
 * variáveis desse período e prevê o próximo.
 */
export function nextPeriodo(valor, tipoPeriodo) {
  if (valor === null || valor === undefined || valor === "") return null;
  const str = String(valor);
  const ano = Number(str.slice(0, 4));

  switch (tipoPeriodo) {
    case "Mês": {
      const mes = Number(str.slice(4, 6));
      return mes === 12 ? `${ano + 1}01` : `${ano}${String(mes + 1).padStart(2, "0")}`;
    }
    case "Trimestre": {
      const t = Number(str.slice(4));
      return t === 4 ? `${ano + 1}1` : `${ano}${t + 1}`;
    }
    case "Semestre": {
      const s = Number(str.slice(4));
      return s === 2 ? `${ano + 1}1` : `${ano}2`;
    }
    case "Ano":
    default:
      return String(ano + 1);
  }
}

/** Nome da unidade de período em minúsculas ("mês", "trimestre", ...). */
export function nomePeriodo(tipoPeriodo) {
  return { "Mês": "mês", "Trimestre": "trimestre", "Semestre": "semestre", "Ano": "ano" }[tipoPeriodo] || "período";
}
