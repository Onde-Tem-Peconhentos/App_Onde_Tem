// src/components/DecisionTreeIcon.jsx
import React from "react";

/**
 * Ícone de árvore de decisão (nó raiz → nós de decisão → folhas), usado no
 * lugar da fórmula no card "Formulação do método" do XGBoost — a predição é
 * a soma de muitas árvores, o que não cabe numa expressão compacta.
 */
export default function DecisionTreeIcon({ size = 132, title = "Árvore de decisão" }) {
  const azul = "#3b82f6";
  const azulEscuro = "#1d4ed8";
  const azulClaro = "#dbeafe";
  const verde = "#16a34a";
  const verdeClaro = "#dcfce7";
  const linha = "#94a3b8";

  const arestas = [
    [60, 22, 32, 58], [60, 22, 88, 58],
    [32, 58, 16, 96], [32, 58, 46, 96],
    [88, 58, 74, 96], [88, 58, 104, 96],
  ];
  const folhas = [16, 46, 74, 104];

  return (
    <svg
      width={size}
      height={size * 0.9}
      viewBox="0 0 120 108"
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      {arestas.map(([x1, y1, x2, y2]) => (
        <line key={`${x1}-${x2}-${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={linha} strokeWidth="2.5" strokeLinecap="round" />
      ))}

      {/* raiz */}
      <rect x="44" y="10" width="32" height="24" rx="6" fill={azulEscuro} />
      <text x="60" y="26" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">x ≤ a</text>

      {/* nós de decisão */}
      {[32, 88].map((cx) => (
        <rect key={cx} x={cx - 14} y="48" width="28" height="20" rx="5" fill={azulClaro} stroke={azul} strokeWidth="2" />
      ))}

      {/* folhas (valores previstos) */}
      {folhas.map((cx) => (
        <circle key={cx} cx={cx} cy="96" r="9" fill={verdeClaro} stroke={verde} strokeWidth="2" />
      ))}
    </svg>
  );
}
