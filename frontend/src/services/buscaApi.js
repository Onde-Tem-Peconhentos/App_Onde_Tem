import axios from "axios";

export const API_URL = "http://localhost:8000";

export async function fetchMunicipios() {
  const res = await axios.get(`${API_URL}/dashboard/municipios`);
  return (res.data || []).map((m) => ({ label: m.nome, value: m.nome }));
}

export async function fetchAnimais() {
  return [
    { label: "Serpente: Jararaca (Botr\u00f3pico)", value: "Jararaca" },
    { label: "Serpente: Cascavel (Crot\u00e1lico)", value: "Cascavel" },
    { label: "Serpente: Coral (Elap\u00eddico)", value: "Coral" },
    { label: "Escorpi\u00e3o (Escorpi\u00f4nico)", value: "Escorpi\u00e3o" },
    { label: "Aranha-marrom (Loxosc\u00e9lico)", value: "Aranha-marrom" },
    { label: "Armadeira (Fon\u00eautrico)", value: "Armadeira" },
    { label: "Aranha n\u00e3o identificada (confirmar atendimento)", value: "Aranha" },
    { label: "Lagarta: Taturana (Lon\u00f4mico)", value: "Lagarta" },
    { label: "Serpente: Surucucu (Laqu\u00e9tico)", value: "Surucucu" },
  ];
}

export async function buscarPostos(form) {
  const res = await axios.get(`${API_URL}/busca/postos`, {
    params: {
      endereco: form.endereco,
      numero: form.numero,
      bairro: form.bairro,
      cep: form.cep, // Aqui o CEP já vai limpo
      municipio: form.municipio,
      latitude: form.latitude,
      longitude: form.longitude,
      animal: form.animal,
      modo: (form.transporte || "").toLowerCase(),
      limite: form.limite || 10,
    },
  });
  return res.data;
}

export async function reverseGeocode(latitude, longitude) {
  const res = await axios.get(`${API_URL}/busca/reverse-geocode`, {
    params: {
      latitude,
      longitude,
    },
  });
  return res.data;
}