import mqtt, { type MqttClient } from 'mqtt';

const BROKERS = [
  { url: 'wss://broker.hivemq.com:8884/mqtt', label: 'hivemq' },
  { url: 'wss://broker.emqx.io:8084/mqtt', label: 'emqx' },
];

export function freshClientId(): string {
  return `mb${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/** Public MQTT-over-WebSocket. Gameplay never depends on a server we run. */
export class Relay {
  label = '';
  connected = false;
  lastError = '';
  private client: MqttClient | null = null;
  private topics = new Set<string>();
  private generation = 0;
  onMessage: (payload: Uint8Array) => void = () => {};

  connect(): Promise<void> {
    this.close();
    this.generation++;
    const gen = this.generation;
    let last = 'Relay brokers did not answer.';
    const attempt = (index: number): Promise<void> => {
      if (index >= BROKERS.length) return Promise.reject(new Error(last));
      const broker = BROKERS[index]!;
      return this.one(broker.url, gen)
        .then(() => {
          this.label = broker.label;
        })
        .catch((err: unknown) => {
          last = err instanceof Error ? err.message : 'Relay failed.';
          this.lastError = last;
          return attempt(index + 1);
        });
    };
    return attempt(0);
  }

  private one(url: string, gen: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const client = mqtt.connect(url, {
        clientId: freshClientId(),
        clean: true,
        reconnectPeriod: 1500,
        connectTimeout: 8000,
        keepalive: 20,
        protocolVersion: 4,
        queueQoSZero: false,
      });
      this.client = client;
      let opened = false;
      const timer = setTimeout(() => fail(new Error('Relay timed out.')), 8000);
      const fail = (err: unknown) => {
        if (opened || gen !== this.generation) return;
        clearTimeout(timer);
        try {
          client.end(true);
        } catch {
          /* already closed */
        }
        reject(err instanceof Error ? err : new Error('Relay failed.'));
      };
      client.on('error', (err) => {
        this.lastError = err instanceof Error ? err.message : 'relay error';
        if (!opened) fail(err);
      });
      client.on('offline', () => {
        if (gen === this.generation) this.connected = false;
      });
      client.on('connect', () => {
        if (gen !== this.generation) return;
        opened = true;
        clearTimeout(timer);
        this.connected = true;
        this.lastError = '';
        for (const topic of this.topics) client.subscribe(topic, { qos: 0 });
        resolve();
      });
      client.on('message', (_topic, payload) => {
        if (gen !== this.generation) return;
        this.onMessage(payload);
      });
    });
  }

  subscribe(topic: string) {
    this.topics.add(topic);
    if (this.client && this.connected) this.client.subscribe(topic, { qos: 0 });
  }

  unsubscribe(topic: string) {
    this.topics.delete(topic);
    if (this.client && this.connected) this.client.unsubscribe(topic);
  }

  publish(topic: string, body: string) {
    if (!this.client || !this.connected) return;
    this.client.publish(topic, body, { qos: 0, retain: false });
  }

  close() {
    this.generation++;
    this.connected = false;
    const client = this.client;
    this.client = null;
    try {
      client?.end(true);
    } catch {
      /* already gone */
    }
  }
}
