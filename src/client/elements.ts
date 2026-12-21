import elements from "../data/elements.json" with { type: "json" };

export const elementName = (id: number) => elements[id].name;
export const elementImage = (id: number) => `/elements/${id}.png`;
export const formatNumber = (n: number) => n.toLocaleString("fr-FR");
