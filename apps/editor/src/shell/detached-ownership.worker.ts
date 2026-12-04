export type OwnershipRequest = { action: "hold"; key: string } |
  { action: "find"; key: string; focus: boolean } | { action: "release" };

const owners = new Map<string, MessagePort>();

self.addEventListener("connect", (event: Event) => {
  const port = (event as MessageEvent).ports[0];
  let ownedKey: string | undefined;
  const release = () => {
    if (ownedKey && owners.get(ownedKey) === port) owners.delete(ownedKey);
    port.close();
  };
  port.addEventListener("close", release);
  port.onmessage = ({ data }: MessageEvent<OwnershipRequest>) => {
    if (data.action === "release") { release(); return; }
    const owner = owners.get(data.key);
    if (data.action === "find") {
      if (data.focus) owner?.postMessage("focus");
      port.postMessage(Boolean(owner));
    } else {
      if (!owner) {
        ownedKey = data.key;
        owners.set(data.key, port);
      }
      port.postMessage(!owner);
    }
  };
});
