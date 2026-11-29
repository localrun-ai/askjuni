// Font files are bundled as data URLs by esbuild (see build.mjs).
declare module '*.woff2' {
  const url: string;
  export default url;
}
