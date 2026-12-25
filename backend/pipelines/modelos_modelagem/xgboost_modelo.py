"""
XGBoost como modelo "de verdade" do pipeline (ao lado de OLS/GWR/GTWR), não
mais como baseline: tem busca de hiperparâmetros própria e interpretação via
SHAP.

- Hiperparâmetros: grid search com validação TEMPORAL rolling-origin dentro
  do treino — cada dobra ajusta em todos os períodos anteriores e valida no
  período seguinte (exatamente a tarefa de previsão real), nos últimos
  `n_folds` períodos do treino. Mesmo princípio anti-vazamento das dobras
  temporais do LassoCV em utils_modelagem. Depois da escolha, o modelo final
  é reajustado com todo o treino. (Um holdout de bloco único — os 25%
  períodos finais — foi testado antes e descartado: em Aranha/semestre o
  erro de validação dele chegava a ser anticorrelacionado com o de teste.)
- SHAP: valores exatos via TreeSHAP nativo do xgboost
  (`Booster.predict(..., pred_contribs=True)`), sem depender do pacote
  `shap`. Para cada observação, predição = base_value + Σ shap_k, então cada
  shap_k é a contribuição (em unidades do alvo — incidência por 100 mil hab.)
  da variável k para AQUELA predição.
"""

import itertools

import numpy as np
import pandas as pd
import xgboost as xgb
from xgboost import XGBRegressor


DEFAULT_PARAM_GRID = {
    "max_depth": [2, 3, 4, 6],
    "learning_rate": [0.03, 0.05, 0.1],
    "n_estimators": [100, 200],
    "min_child_weight": [1, 10],
}

# Hiperparâmetros fixos (não buscados) — os mesmos do antigo baseline.
FIXED_PARAMS = dict(subsample=0.8, colsample_bytree=0.8, n_jobs=-1)

N_BINS_DEPENDENCIA = 10


def _make_model(params, random_state):
    return XGBRegressor(**FIXED_PARAMS, **params, random_state=random_state)


def _rolling_origin_folds(train_df, n_folds):
    """Dobras (máscara_ajuste, máscara_validação): cada um dos últimos
    `n_folds` períodos do treino é validado com um modelo ajustado em TODOS
    os períodos anteriores a ele. Lista vazia se houver só 1 período (não dá
    pra validar sem vazar)."""
    periodo = train_df["periodo"].astype(int).values
    periods = sorted(set(periodo))
    n = min(n_folds, len(periods) - 1)
    return [(periodo < v, periodo == v) for v in periods[len(periods) - n:]] if n > 0 else []


def resumo_shap(shap_values, X, feature_names, n_bins=N_BINS_DEPENDENCIA):
    """Resumo serializável dos valores SHAP de uma amostra.

    `shap_values`: (n, p+1) — última coluna é o base_value (bias) do
    TreeSHAP. Por variável:
      - media_abs: média de |SHAP| — importância global (quanto, em média, a
        variável move a predição, em unidades do alvo);
      - media: média de SHAP com sinal;
      - direcao: correlação entre o valor da variável e o seu SHAP (>0:
        valores altos da variável aumentam a predição; <0: diminuem; perto
        de 0: efeito não monotônico/sem padrão claro);
      - dependencia: curva de dependência resumida — SHAP médio por faixa
        (quantis) do valor da variável.
    """
    contribs = shap_values[:, :-1]
    base_value = float(np.mean(shap_values[:, -1]))

    variaveis = {}
    for j, nome in enumerate(feature_names):
        x = np.asarray(X[:, j], dtype=float)
        s = np.asarray(contribs[:, j], dtype=float)

        direcao = None
        if np.std(x) > 0 and np.std(s) > 0:
            direcao = float(np.corrcoef(x, s)[0, 1])

        edges = np.unique(np.quantile(x, np.linspace(0, 1, n_bins + 1)))
        dependencia = []
        if len(edges) >= 2:
            idx = np.clip(np.searchsorted(edges, x, side="right") - 1, 0, len(edges) - 2)
            for b in range(len(edges) - 1):
                mask = idx == b
                if mask.any():
                    dependencia.append({
                        "x": float(np.median(x[mask])),
                        "shap": float(np.mean(s[mask])),
                        "n": int(mask.sum()),
                    })
        else:
            dependencia.append({"x": float(x[0]), "shap": float(np.mean(s)), "n": int(len(x))})

        variaveis[nome] = {
            "media_abs": float(np.mean(np.abs(s))),
            "media": float(np.mean(s)),
            "direcao": direcao,
            "dependencia": dependencia,
        }

    return {
        "tipo": "shap",
        "base_value": base_value,
        "n_observacoes": int(contribs.shape[0]),
        "variaveis": variaveis,
    }


def fit_predict_xgboost(
    train_df,
    test_df,
    selected_features,
    imputer,
    target_col="y_next",
    param_grid=None,
    n_folds=4,
    random_state=42,
    verbose=True,
):
    """Ajusta o XGBoost com busca de hiperparâmetros por validação temporal
    rolling-origin.

    `imputer` é o mesmo SimpleImputer já ajustado em
    train_df[selected_features] pelo OLS (utils_modelagem), para que todos os
    modelos vejam exatamente as mesmas features e a mesma imputação.
    """
    param_grid = param_grid or DEFAULT_PARAM_GRID

    X_train = imputer.transform(train_df[selected_features].replace([np.inf, -np.inf], np.nan))
    X_test = imputer.transform(test_df[selected_features].replace([np.inf, -np.inf], np.nan))
    y_train = train_df[target_col].astype(float).values

    nomes = list(param_grid.keys())
    candidatos = [dict(zip(nomes, valores)) for valores in itertools.product(*param_grid.values())]

    folds = _rolling_origin_folds(train_df, n_folds)
    busca = []
    if not folds:
        best_params = {k: v[0] for k, v in param_grid.items()}
        if verbose:
            print("[XGBoost] Só 1 período de treino — sem busca, usando parâmetros padrão.")
    else:
        for params in candidatos:
            mses = []
            for fit_mask, valid_mask in folds:
                modelo = _make_model(params, random_state)
                modelo.fit(X_train[fit_mask], y_train[fit_mask])
                yhat_valid = np.maximum(0, modelo.predict(X_train[valid_mask]))
                mses.append(float(np.mean((y_train[valid_mask] - yhat_valid) ** 2)))
            busca.append({**params, "mse_validacao": float(np.mean(mses))})
        busca_df = pd.DataFrame(busca).sort_values("mse_validacao").reset_index(drop=True)
        best_params = {k: busca_df.loc[0, k] for k in nomes}
        best_params = {k: (int(v) if float(v).is_integer() else float(v)) for k, v in best_params.items()}
        if verbose:
            print(f"[XGBoost] Melhores hiperparâmetros (rolling-origin, {len(folds)} dobras): {best_params} "
                  f"| MSE validação: {busca_df.loc[0, 'mse_validacao']:.6f}")

    modelo_final = _make_model(best_params, random_state)
    modelo_final.fit(X_train, y_train)
    yhat_test = np.maximum(0, modelo_final.predict(X_test).astype(float))

    shap_test = modelo_final.get_booster().predict(
        xgb.DMatrix(X_test), pred_contribs=True
    )

    return {
        "yhat": yhat_test,
        "model": modelo_final,
        "imputer": imputer,
        "best_params": best_params,
        "busca": busca,
        "shap": resumo_shap(shap_test, X_test, selected_features),
    }


def predict_xgboost(xgb_out, X_raw):
    """Predição (≥0) para um novo conjunto de linhas (ex.: forecast)."""
    X = xgb_out["imputer"].transform(X_raw.replace([np.inf, -np.inf], np.nan))
    return np.maximum(0, xgb_out["model"].predict(X).astype(float))
