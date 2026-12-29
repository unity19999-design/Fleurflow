export type TokenMetadata = {
  name?: string;
  symbol?: string;
  description?: string;
  image?: string;
};

export function decodeMetadataUri(uri: string | undefined): TokenMetadata {
  if (!uri) return {};
  try {
    if (uri.startsWith("data:application/json;base64,")) {
      const json = atob(uri.slice("data:application/json;base64,".length));
      return JSON.parse(json) as TokenMetadata;
    }
    if (uri.startsWith("data:application/json,")) {
      return JSON.parse(decodeURIComponent(uri.slice("data:application/json,".length))) as TokenMetadata;
    }
  } catch {
    return {};
  }
  return {};
}

export function encodeMetadataUri(input: {
  name: string;
  symbol: string;
  description: string;
}): string {
  const payload = {
    name: input.name,
    symbol: input.symbol,
    description: input.description,
    launchpad: "GIWA PUMP",
    configId: 252,
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return `data:application/json;base64,${btoa(binary)}`;
}

export function safeImageUrl(value: string | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("https://") || value.startsWith("data:image/")) return value;
  return null;
}
