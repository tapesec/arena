import { currentLanguage } from "../../i18n";

export const formatNumber = (n: number) => n.toLocaleString(currentLanguage() === "fr" ? "fr-FR" : "en-US");
