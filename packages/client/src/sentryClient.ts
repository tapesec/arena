// Functions of the Sentry kit used by errorReporting.ts, imported one by one: the rest of the kit (performance
// monitoring, replay…) stays out of the file the game loads.
export { breadcrumbsIntegration, captureException, init, setTags } from "@sentry/browser";
