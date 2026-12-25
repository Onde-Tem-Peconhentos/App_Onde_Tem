// src/components/VariablesList.jsx

import React, { useState } from "react";
import { getCovariavel, classifyVariable, CATEGORIAS } from "../data/variaveis";
import { sinalShap } from "./ShapPanel";
import styles from "../pages/styles/Modelos.module.css";

function fmtCoef(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  return Number(v).toPrecision(3);
}

// Unidades reconhecidas no fim da descrição da variável, ex. "(°C)." — usadas
// na frase de interpretação do coeficiente. Fora destas regras (índices,
// seno/cosseno, logs...) a frase usa "un.".
const UNIDADES = new Set(["°C", "mm", "%", "hPa", "m", "km²", "hab/km²", "MJ/m²", "MJ/m²/dia"]);

// Variáveis guardadas como proporção 0–1 (razões calculadas na query de
// modelagem, IDHM): "+1" seria um salto impossível, então o passo é +0,1.
const FRACOES = /^(perc_pop_rural|perc_pop_urbana|perc_apartamento|perc_casa|perc_vila_condominio|perc_total_moradia|idhm.*)$/;
const INCIDENCIAS = /^(incidencia_100k|inc_l1|inc_viz)$/;
// Percentuais já guardados em 0–100.
const PONTOS_PERCENTUAIS = /^(perc_homens|perc_veg)$/;

function unidadeVariavel(nomeBruto, variavel) {
  if (INCIDENCIAS.test(nomeBruto)) return "/100k";
  if (/^dist_.*_km$/.test(nomeBruto)) return "km";
  if (PONTOS_PERCENTUAIS.test(nomeBruto)) return "p.p.";
  // Defasagem (ex.: temp_l1): mesma unidade da variável original.
  const base = nomeBruto.match(/^(.+)_l\d+$/)?.[1];
  if (base && base !== nomeBruto) return unidadeVariavel(base, getCovariavel(base));
  const descricao = variavel?.descricao || "";
  const m = descricao.match(/\(([^()]+)\)\.?\s*$/);
  if (m && UNIDADES.has(m[1])) return m[1];
  if (/^(quantidade de dias|maior sequência de dias)/i.test(descricao)) return "dia";
  return "un.";
}

/** Passo da frase: 0,1 nas proporções; nas demais, 1 — multiplicado por 10
 * (até 1000) enquanto o efeito ficar pequeno demais pra ler. */
function passoVariavel(nomeBruto, coef) {
  if (FRACOES.test(nomeBruto)) return 0.1;
  let passo = 1;
  while (Math.abs(coef * passo) < 0.01 && passo < 1000) passo *= 10;
  return passo;
}

function fmtEfeito(v) {
  const n = Number(v);
  const abs = Math.abs(n);
  const texto = abs >= 1
    ? abs.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
    : abs.toLocaleString("pt-BR", { maximumSignificantDigits: 2 });
  return `${n < 0 ? "−" : "+"}${texto}`;
}

/** Nome curto da variável para a frase, a partir da descrição cadastrada
 * (corta parênteses/apostos e qualificadores longos) — ex. "temperatura
 * mínima registrada no período (°C)." → "temperatura mínima". */
function nomeCurto(nomeBruto, variavel) {
  const descricao = variavel?.descricao;
  if (!descricao) return variavel?.sigla || nomeBruto;
  const nome = descricao
    .split(/\s*\(|\s+—|,|\s+no mesmo período/)[0]
    .replace(/\.$/, "")
    .replace(/^quantidade de /i, "")
    .replace(/^percentual d[aeo]s? /i, "")
    .replace(/^incidência observada no período anterior$/i, "incidência do período anterior")
    .replace(/ do período atual$/i, " atual")
    .replace(/\s+(no|do|em cada) período$/i, "")
    .replace(/ registrad[ao]s?$/i, "")
    .replace(/ (do ar|do município|mais próximos?)$/i, "")
    .trim();
  // Mantém siglas (ex.: "IDHM"): só baixa a 1ª letra de palavra comum.
  return /^[A-ZÀ-Ú]{2}/.test(nome) ? nome : nome.charAt(0).toLowerCase() + nome.slice(1);
}

const PERIODO_SEGUINTE = {
  "Mês": "do mês seguinte",
  "Trimestre": "do trimestre seguinte",
  "Semestre": "do semestre seguinte",
  "Ano": "do ano seguinte",
};

/** Frase descritiva (até 2 linhas): "Cada +1 °C de temperatura média do ar
 * eleva a incidência do trimestre seguinte em 1,94 /100k hab." — efeito do
 * passo da variável na incidência prevista do próximo período (os modelos
 * são ajustados nas unidades originais das variáveis, sem padronização). Nos
 * modelos locais usa a mediana dos coeficientes entre municípios e avisa
 * quando o sinal muda de um município para outro. */
function interpretacao(nomeBruto, pesos, variavel, tempo) {
  const valor = pesos?.coeficientes?.[nomeBruto];
  if (valor === undefined || valor === null) return null;

  const local = pesos.tipo === "quantis_locais";
  const coef = local ? valor.mediana : valor;
  const passo = passoVariavel(nomeBruto, coef);
  // Proporções 0–1: o passo de 0,1 é lido como +10 pontos percentuais
  // (exceto IDHM e MORADIA — índice e razão domicílios/população, não
  // percentuais).
  const unidade = unidadeVariavel(nomeBruto, variavel);
  const prefixo = FRACOES.test(nomeBruto) && !/^(idhm|perc_total_moradia)/.test(nomeBruto)
    ? "+10 p.p."
    : `+${passo.toLocaleString("pt-BR")}${unidade === "un." ? "" : ` ${unidade}`}`;
  const nome = nomeCurto(nomeBruto, variavel);

  if (local && Math.sign(valor.q1) !== Math.sign(valor.q3)) {
    return `O efeito de ${nome} muda de sinal entre os municípios.`;
  }
  // Contagens de dias: "Cada dia a mais de calor intenso…" em vez de
  // "Cada +1 dia de dias de calor intenso…".
  const sujeito = unidade === "dia" && passo === 1
    ? (/^dias /.test(nome) ? `Cada dia a mais ${nome.slice(5)}` : `Cada dia a mais na ${nome}`)
    : `Cada ${prefixo} de ${nome}`;
  const efeito = coef * passo;
  const verbo = efeito >= 0 ? "eleva" : "reduz";
  const quando = PERIODO_SEGUINTE[tempo] || "do período seguinte";
  const valorTxt = fmtEfeito(efeito).slice(1); // sem sinal: o verbo já diz a direção
  return `${sujeito} ${verbo} a incidência ${quando} em ${valorTxt}/100k hab.${local ? " (mediana)" : ""}`;
}

/** Bloco de estatística compacto (label + valor), usado tanto com dado real
 * quanto como "mockup" (placeholder em traço) quando ainda não há dado —
 * mantém o card com a mesma forma nos dois casos. */
function StatBlock({ label, children, className = "" }) {
  return (
    <div className={`${styles.flipStat} ${className}`}>
      <span className={styles.flipStatLabel}>{label}</span>
      <span className={styles.flipStatValue}>{children}</span>
    </div>
  );
}

/**
 * Sinal da relação entre a variável e o alvo:
 *  - OLS (coeficiente único): sinal direto do coeficiente.
 *  - Modelos locais (GWR/GWR-Adaptativo/GTWR, quartis entre municípios):
 *    "positivo"/"negativo" só quando Q1 e Q3 têm o mesmo sinal (a relação é
 *    consistente entre municípios); quando os quartis têm sinais diferentes,
 *    a direção varia de município pra município — não dá pra resumir num
 *    único sentido, então marca como "misto" em vez de arredondar pra um lado.
 */
function sinalRelacao(pesos, nomeBruto) {
  const valor = pesos?.coeficientes?.[nomeBruto];
  if (valor === undefined || valor === null) return null;

  if (pesos.tipo === "quantis_locais") {
    const sq1 = Math.sign(valor.q1);
    const sq3 = Math.sign(valor.q3);
    if (sq1 === 0 || sq3 === 0 || sq1 !== sq3) return "misto";
    return sq1 > 0 ? "positivo" : "negativo";
  }

  const s = Math.sign(valor);
  if (s === 0) return "misto";
  return s > 0 ? "positivo" : "negativo";
}

/** XGBoost não tem coeficientes: o sinal vem da direção SHAP (correlação
 * entre o valor da variável e sua contribuição SHAP no teste). */
function sinalVariavel(pesos, shap, nomeBruto) {
  const v = shap?.variaveis?.[nomeBruto];
  if (v) return sinalShap(v.direcao);
  return sinalRelacao(pesos, nomeBruto);
}

function ShapStats({ nomeBruto, shap, sinal }) {
  const v = shap?.variaveis?.[nomeBruto];
  if (!v) return <StatBlock label="|SHAP| médio">—</StatBlock>;
  return (
    <div className={styles.flipCoefGroup}>
      <StatBlock label="|SHAP| médio">
        <SetaSinal sinal={sinal} /> {fmtCoef(v.media_abs)}
      </StatBlock>
      <StatBlock label="Direção (corr.)">{fmtCoef(v.direcao)}</StatBlock>
    </div>
  );
}

function SetaSinal({ sinal }) {
  if (sinal === "positivo") {
    return <span className={`${styles.signArrow} ${styles.signArrowUp}`} title="Relação positiva com a incidência">▲</span>;
  }
  if (sinal === "negativo") {
    return <span className={`${styles.signArrow} ${styles.signArrowDown}`} title="Relação negativa com a incidência">▼</span>;
  }
  if (sinal === "misto") {
    return (
      <span className={`${styles.signArrow} ${styles.signArrowMixed}`} title="Direção varia entre municípios (Q1 e Q3 do coeficiente têm sinais diferentes)">
        ↕
      </span>
    );
  }
  return <span className={`${styles.signArrow} ${styles.signArrowMixed}`} title="Sem coeficiente disponível">—</span>;
}

function CoeficienteStats({ nomeBruto, pesos, sinal }) {
  const valor = pesos?.coeficientes?.[nomeBruto];

  if (!pesos || valor === undefined) {
    return <StatBlock label="Coeficiente">—</StatBlock>;
  }

  if (pesos.tipo === "quantis_locais") {
    return (
      <div className={styles.flipCoefGroup}>
        <StatBlock label="Coef. (mediana)">
          <SetaSinal sinal={sinal} /> {fmtCoef(valor.mediana)}
        </StatBlock>
        <StatBlock label="Q1" className={styles.flipStatOpcional}>{fmtCoef(valor.q1)}</StatBlock>
        <StatBlock label="Q3" className={styles.flipStatOpcional}>{fmtCoef(valor.q3)}</StatBlock>
      </div>
    );
  }

  return (
    <StatBlock label="Coeficiente (global)">
      <SetaSinal sinal={sinal} /> {fmtCoef(valor)}
    </StatBlock>
  );
}

function EstabilidadeStats({ nomeBruto, estabilidade }) {
  const dado = estabilidade?.[nomeBruto];

  if (!dado) {
    return <StatBlock label="Estabilidade">—</StatBlock>;
  }

  const { n_janelas_selecionada, n_janelas_total, frequencia } = dado;
  const percent = (frequencia * 100).toFixed(0);

  return (
    <StatBlock label="Estabilidade (% de janelas)">
      {percent}%
      <span className={styles.flipStatSub}> ({n_janelas_selecionada}/{n_janelas_total} janelas)</span>
      {frequencia < 0.5 && <span className={styles.flipCardWarning} title="Menos de 50% — tratar com cautela"> ⚠</span>}
    </StatBlock>
  );
}

export default function VariablesList({ metrics, tempo }) {
  const variaveis = metrics?.meta?.selected_features || [];
  const pesos = metrics?.pesos_variaveis;
  const shap = metrics?.shap;
  const estabilidade = metrics?.estabilidade_variaveis;
  const [viradas, setViradas] = useState(() => new Set());

  if (!variaveis || variaveis.length === 0) {
    return <p>Nenhuma variável selecionada para este modelo.</p>;
  }

  const toggleVirada = (nomeBruto) => {
    setViradas((prev) => {
      const next = new Set(prev);
      if (next.has(nomeBruto)) next.delete(nomeBruto);
      else next.add(nomeBruto);
      return next;
    });
  };

  return (
    <div className={styles.variableList}>
      {variaveis.map((nomeBruto) => {
        const variavel = getCovariavel(nomeBruto);
        const categoria = classifyVariable(nomeBruto);
        const { label: categoriaLabel, color: categoriaCor } = CATEGORIAS[categoria];
        const codigo = variavel?.sigla || nomeBruto;
        const virada = viradas.has(nomeBruto);
        const sinal = sinalVariavel(pesos, shap, nomeBruto);

        return (
          <div
            key={nomeBruto}
            className={styles.flipCardOuter}
            onClick={() => toggleVirada(nomeBruto)}
            role="button"
            tabIndex={0}
            title="Clique para ver coeficiente e estabilidade"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleVirada(nomeBruto);
              }
            }}
          >
            <div className={`${styles.flipCardInner} ${virada ? styles.flipCardFlipped : ""}`}>
              <div className={`${styles.flipCardFace} ${styles.variableItem}`}>
                <span className={styles.variableCode}>{codigo}</span>
                <SetaSinal sinal={sinal} />
                <span
                  className={styles.categoryTag}
                  style={{ backgroundColor: `${categoriaCor}1a`, color: categoriaCor }}
                  title="Categoria da variável"
                >
                  {categoriaLabel}
                </span>
                <span className={styles.variableText}>
                  {variavel
                    ? <>É a {variavel.descricao}</>
                    : <>Coluna <code>{nomeBruto}</code> (sem descrição cadastrada ainda).</>}
                </span>
              </div>

              <div className={`${styles.flipCardFace} ${styles.flipCardBack}`}>
                <span className={styles.variableCode}>{codigo}</span>
                {shap
                  ? <ShapStats nomeBruto={nomeBruto} shap={shap} sinal={sinal} />
                  : <CoeficienteStats nomeBruto={nomeBruto} pesos={pesos} sinal={sinal} />}
                <EstabilidadeStats nomeBruto={nomeBruto} estabilidade={estabilidade} />
                {!shap && interpretacao(nomeBruto, pesos, variavel, tempo) && (
                  <p className={styles.flipInterpretacao}>{interpretacao(nomeBruto, pesos, variavel, tempo)}</p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
