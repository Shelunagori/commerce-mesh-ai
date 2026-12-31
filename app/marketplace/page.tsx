import Link from "next/link";
import { merchants, products } from "@/lib/domain";
import { db } from "@/db/client";
import * as s from "@/db/schema";
export const dynamic = "force-dynamic";
export default async function Marketplace() {
  const stock = await db.select().from(s.inventory);
  const capabilities = await db.select().from(s.merchantCapabilities);
  const merchantRows = merchants.map((m) => ({
    ...m,
    activeCapabilities: m.capabilities.filter((protocol) =>
      capabilities.some(
        (row) =>
          row.merchantId === m.id && row.protocol === protocol && row.enabled,
      ),
    ),
  }));
  const prices = await db
    .select({ id: s.products.id, priceCents: s.products.priceCents })
    .from(s.products);
  const stockFor = (id: string) =>
    stock.find((row) => row.variantId === id)?.quantity || 0;
  return (
    <main className="content">
      <span className="eyebrow">Merchant network</span>
      <h1 className="page-title">Independent merchants, one network.</h1>
      <p className="subtitle">
        Explore catalogs, availability and commerce capabilities across the
        controlled demo network.
      </p>
      <div className="grid-3">
        {merchantRows.map((m) => (
          <div className="panel merchant-card" key={m.id}>
            <div className="merchant-top">
              <span
                className="merchant-symbol"
                style={{ background: m.accent }}
              >
                {m.name[0]}
              </span>
              <span
                className={`tag ${m.activeCapabilities.length ? "success" : "amber"}`}
              >
                {m.activeCapabilities.length ? "Connected" : "Unavailable"}
              </span>
            </div>
            <div>
              <h3>{m.name}</h3>
              <p>{m.description}</p>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {m.activeCapabilities.map((p) => (
                <span className="tag teal" key={p}>
                  {p === "webmcp" ? "WebMCP · HTTP compatibility" : p === "ucp" ? "UCP subset" : p === "browser" ? process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://") ? "Remote browser" : "Local browser" : "Direct API"}
                </span>
              ))}
            </div>
            <div className="requirement-row">
              <span>Catalog</span>
              <strong>
                {products.filter((p) => p.merchantId === m.id).length} products
              </strong>
            </div>
            <div className="requirement-row">
              <span>Delivery</span>
              <strong>{m.deliveryDays} days</strong>
            </div>
            <Link className="btn" href={`/store/${m.id}`}>
              Open storefront →
            </Link>
          </div>
        ))}
      </div>
      <div className="section-head">
        <h2>Network catalog</h2>
        <small>Live local inventory</small>
      </div>
      <div className="panel table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Merchant</th>
              <th>Variants</th>
              <th>Available</th>
              <th>Price</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                </td>
                <td>{merchants.find((m) => m.id === p.merchantId)?.name}</td>
                <td>{p.variants.length}</td>
                <td>
                  {p.variants.reduce((sum, v) => sum + stockFor(v.id), 0)}
                </td>
                <td>
                  $
                  {(
                    (prices.find((row) => row.id === p.id)?.priceCents ||
                      p.priceCents) / 100
                  ).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
