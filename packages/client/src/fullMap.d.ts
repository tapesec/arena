// A whole map file, see lightMatchMap in vite.config.ts.
declare module "*.json?full" {
  const map: unknown;
  export default map;
}
