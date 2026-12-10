interface ImportMetaEnv {
  readonly VITE_PLATFORM_BASE_DOMAIN?: string;
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
