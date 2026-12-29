import { useEffect, useState } from "react";
import { loadLaunchConfig, type LaunchConfigView } from "../lib/ammora";
import { friendlyRpcError } from "../lib/chain";

export function useLaunchConfig() {
  const [config, setConfig] = useState<LaunchConfigView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadLaunchConfig()
      .then((next) => {
        if (!cancelled) {
          setConfig(next);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(friendlyRpcError(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { config, error };
}
