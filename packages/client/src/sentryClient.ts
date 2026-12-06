// Fonctions du kit Sentry utilisées par errorReporting.ts, importées une à une : le reste du kit (suivi des
// performances, rejeu…) n'entre pas dans le fichier chargé par le jeu.
export { breadcrumbsIntegration, init, setTags } from "@sentry/browser";
