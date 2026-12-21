import {
  addNetworkStateListener,
  getNetworkStateAsync,
  NetworkStateType,
  type NetworkState,
} from "expo-network";
import { useEffect, useState } from "react";

type Connection = "checking" | "offline" | "available";

/** When the OS cannot determine reachability, try the request and handle its error. */
export function useFieldConnection(): Connection {
  const [connection, setConnection] = useState<Connection>("checking");
  useEffect(() => {
    let active = true;
    let receivedUpdate = false;
    const update = ({ type, isConnected, isInternetReachable }: NetworkState) => {
      if (!active) return;
      const offline =
        isInternetReachable === false ||
        (isConnected === false && type !== NetworkStateType.UNKNOWN);
      setConnection(offline ? "offline" : "available");
    };
    const listener = addNetworkStateListener((state) => {
      receivedUpdate = true;
      update(state);
    });
    void getNetworkStateAsync().then(
      (state) => {
        if (!receivedUpdate) update(state);
      },
      () => {
        if (!receivedUpdate) update({});
      },
    );
    return () => {
      active = false;
      listener.remove();
    };
  }, []);
  return connection;
}
