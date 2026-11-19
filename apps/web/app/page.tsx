import { PRODUCT_NAME } from "@pulsewatch/config";
import type { ProductIdentity } from "@pulsewatch/contracts";

const product: ProductIdentity = { name: PRODUCT_NAME };

export default function HomePage() {
  return (
    <main>
      <p className="eyebrow">API monitoring &amp; incident management</p>
      <h1>{product.name}</h1>
      <p className="intro">
        Track API availability, understand incidents, and keep your team
        informed.
      </p>
      <section aria-labelledby="development-status">
        <h2 id="development-status">In development</h2>
        <p>
          Monitoring and account features are not available yet. This is the
          initial PulseWatch frontend.
        </p>
      </section>
    </main>
  );
}
