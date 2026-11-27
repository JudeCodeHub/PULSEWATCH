import net, { type Socket, type TcpNetConnectOpts } from "node:net";
import tls, { type ConnectionOptions, type TLSSocket } from "node:tls";
import {
  resolvePublicTargetAddresses,
  type TargetResolver,
} from "./dns-policy.js";
import { ipAddressKey, isIpLiteral } from "./ip-policy.js";

export class OutboundPeerError extends Error {
  constructor() {
    super("Connected peer does not match the validated target address.");
    this.name = "OutboundPeerError";
  }
}

export interface SocketConnector {
  connectTcp(options: TcpNetConnectOpts): Socket;
  connectTls(options: ConnectionOptions): TLSSocket;
}

const systemConnector: SocketConnector = {
  connectTcp: (options) => net.connect(options),
  connectTls: (options) => tls.connect(options),
};

export interface PinnedConnection {
  socket: Socket | TLSSocket;
  address: string;
  hostHeader: string;
  servername: string | null;
}

function waitForConnection(
  socket: Socket | TLSSocket,
  event: "connect" | "secureConnect",
): Promise<void> {
  return new Promise((resolve, reject) => {
    const connected = () => {
      socket.off("error", failed);
      resolve();
    };
    const failed = (error: Error) => {
      socket.off(event, connected);
      reject(error);
    };
    socket.once(event, connected);
    socket.once("error", failed);
  });
}

export async function connectPinnedTarget(
  target: URL,
  resolver?: TargetResolver,
  connector: SocketConnector = systemConnector,
): Promise<PinnedConnection> {
  const hostname = target.hostname.startsWith("[")
    ? target.hostname.slice(1, -1)
    : target.hostname;
  const addresses = await resolvePublicTargetAddresses(
    target.hostname,
    resolver,
  );
  const address = addresses[0];
  if (!address) throw new OutboundPeerError();
  const port = target.port
    ? Number(target.port)
    : target.protocol === "https:"
      ? 443
      : 80;
  const family = address.includes(":") ? 6 : 4;
  const servername = isIpLiteral(hostname) ? null : hostname;
  const socket =
    target.protocol === "https:"
      ? connector.connectTls({
          host: address,
          port,
          ...(servername ? { servername } : {}),
          rejectUnauthorized: true,
        })
      : connector.connectTcp({ host: address, port, family });

  try {
    await waitForConnection(
      socket,
      target.protocol === "https:" ? "secureConnect" : "connect",
    );
    if (
      !socket.remoteAddress ||
      ipAddressKey(socket.remoteAddress) !== ipAddressKey(address)
    ) {
      throw new OutboundPeerError();
    }
  } catch (error) {
    socket.destroy();
    throw error;
  }

  return {
    socket,
    address,
    hostHeader: target.host,
    servername,
  };
}
