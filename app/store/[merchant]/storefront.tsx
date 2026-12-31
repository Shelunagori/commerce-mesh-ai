"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Merchant, Product } from "@/lib/domain";
import { formatMoney } from "@/lib/domain";
export default function Storefront({
  merchant,
  products,
}: {
  merchant: Merchant;
  products: Product[];
}) {
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<{ product: Product; variantId: string }[]>(
    [],
  );
  const [message, setMessage] = useState("");
  const [webMcpStatus, setWebMcpStatus] = useState("Checking browser support…");
  const [busy, setBusy] = useState(false);
  const [browserApproval] = useState<{
    id: string;
    accessToken: string;
    browserSecret: string;
    totalCents: number;
    idempotencyKey: string;
  } | null>(() => {
    if (typeof window === "undefined" || merchant.id !== "stillform")
      return null;
    try {
      return JSON.parse(
        sessionStorage.getItem("commerce_browser_approval") || "null",
      );
    } catch {
      sessionStorage.removeItem("commerce_browser_approval");
      return null;
    }
  });
  const [checkoutSession, setCheckoutSession] = useState<{
    id: string;
    accessToken: string;
    totalCents: number;
    protocol: string;
    executionMode: string;
  } | null>(null);
  useEffect(() => {
    if (merchant.id !== "fieldwork") return;
    type Tool = {
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
      execute: (
        input: Record<string, unknown>,
        options?: { signal: AbortSignal },
      ) => unknown;
      annotations?: { readOnlyHint: boolean };
    };
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (tool: Tool, options: { signal: AbortSignal }) => Promise<unknown>;
          getTools?: () => Promise<{ name: string }[]>;
          waitForToolsUntil?: (promise: Promise<unknown>) => void;
          addEventListener?: (type: string, listener: EventListener) => void;
          removeEventListener?: (type: string, listener: EventListener) => void;
        };
      }
    ).modelContext;
    if (!context) {
      queueMicrotask(() =>
        setWebMcpStatus("Native WebMCP unavailable · HTTP compatibility"),
      );
      return;
    }
    const controller = new AbortController();
    const names = ["fieldwork_search_products", "fieldwork_check_inventory", "fieldwork_add_to_cart", "fieldwork_create_checkout"];
    const refreshStatus = async () => {
      if (!context.getTools) return;
      try {
        const available = new Set((await context.getTools()).map((tool) => tool.name));
        if (!controller.signal.aborted)
          setWebMcpStatus(names.every((name) => available.has(name))
            ? "Native WebMCP tools registered"
            : "Native registration incomplete · HTTP compatibility");
      } catch (error) {
        console.error("WebMCP tool discovery failed", error);
        if (!controller.signal.aborted)
          setWebMcpStatus("Native registry unavailable · HTTP compatibility");
      }
    };
    const onToolChange: EventListener = () => { void refreshStatus(); };
    context.addEventListener?.("toolchange", onToolChange);
    const register = async () => {
      const tools: Tool[] = [
        {
          name: "fieldwork_search_products",
          description: "Search this merchant catalog",
          inputSchema: {
            type: "object",
            properties: { query: { type: "string" } },
            required: ["query"],
          },
          annotations: { readOnlyHint: true },
          execute: ({ query }) =>
            products.filter(
              (p) =>
                p.name.toLowerCase().includes(String(query).toLowerCase()) ||
                p.category.includes(String(query).toLowerCase()),
            ),
        },
        {
          name: "fieldwork_check_inventory",
          description: "Check availability for a product variant",
          inputSchema: {
            type: "object",
            properties: { variantId: { type: "string" } },
            required: ["variantId"],
          },
          annotations: { readOnlyHint: true },
          execute: async ({ variantId }, options) => {
            if (
              !products.some((p) => p.variants.some((v) => v.id === variantId))
            )
              return { error: "Variant unavailable for this merchant" };
            const response = await fetch(
              `/api/store/${merchant.id}/inventory?variantId=${encodeURIComponent(String(variantId))}`,
              { signal: options?.signal },
            );
            return response.json();
          },
        },
        {
          name: "fieldwork_create_checkout",
          description:
            "Create a sandbox checkout for one variant; payment still requires explicit approval",
          inputSchema: {
            type: "object",
            properties: { variantId: { type: "string" } },
            required: ["variantId"],
          },
          annotations: { readOnlyHint: false },
          execute: async ({ variantId }, options) => {
            const product = products.find((p) =>
              p.variants.some((v) => v.id === variantId),
            );
            if (!product) return { error: "Variant unavailable" };
            const response = await fetch("/api/checkout", {
              method: "POST",
              headers: { "content-type": "application/json" },
              signal: options?.signal,
              body: JSON.stringify({
                productId: product.id,
                variantId,
                quantity: 1,
              }),
            });
            return response.json();
          },
        },
        {
          name: "fieldwork_add_to_cart",
          description: "Add one product variant to the visible cart",
          inputSchema: {
            type: "object",
            properties: { variantId: { type: "string" } },
            required: ["variantId"],
          },
          annotations: { readOnlyHint: false },
          execute: ({ variantId }) => {
            const product = products.find((p) =>
              p.variants.some((v) => v.id === variantId),
            );
            if (!product) return { error: "Variant unavailable" };
            setCart((current) => [
              ...current,
              { product, variantId: String(variantId) },
            ]);
            return { added: product.name };
          },
        },
      ];
      for (const tool of tools) {
        if (controller.signal.aborted) break;
        await context.registerTool(tool, { signal: controller.signal });
      }
      await refreshStatus();
    };
    const registration = register().catch(async (error) => {
      console.error("WebMCP tool registration failed", error);
      if (!controller.signal.aborted) {
        await refreshStatus();
        if (!context.getTools)
          setWebMcpStatus("Native registration failed · HTTP compatibility");
      }
    });
    context.waitForToolsUntil?.(registration);
    return () => {
      controller.abort();
      context.removeEventListener?.("toolchange", onToolChange);
    };
  }, [merchant.id, products]);
  function add(product: Product) {
    const variantId = variants[product.id] || product.variants[0].id;
    setCart([{ product, variantId }]);
    setCheckoutSession(null);
    setMessage(
      `${product.name} added to cart. This demo checkout supports one variant at a time.`,
    );
  }
  async function checkout() {
    if (!cart.length) return;
    setBusy(true);
    setMessage("");
    try {
      const item = cart[0];
      if (browserApproval) {
        const response = await fetch(`/api/checkout/${browserApproval.id}`, {
          headers: { "x-checkout-token": browserApproval.accessToken },
        });
        const current = await response.json();
        if (
          !response.ok ||
          current.status !== "pending_approval" ||
          current.totalCents !== browserApproval.totalCents ||
          current.protocol !== "browser" ||
          current.productId !== item.product.id ||
          current.variantId !== item.variantId ||
          current.quantity !== 1
        )
          throw Error(
            "Browser checkout quote changed; fresh approval required",
          );
        setCheckoutSession({
          ...current,
          id: browserApproval.id,
          accessToken: browserApproval.accessToken,
          executionMode: "browser checkout",
        });
        setMessage(
          `Checkout ${browserApproval.id.slice(0, 8)} ready. Review the final quote below.`,
        );
        return;
      }
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          productId: item.product.id,
          variantId: item.variantId,
          quantity: 1,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setCheckoutSession(data);
      setMessage(
        `Checkout ${data.id.slice(0, 8)} created. Final total ${formatMoney(data.totalCents)}. Review the quote below and explicitly approve the sandbox purchase.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Checkout failed");
    } finally {
      setBusy(false);
    }
  }
  async function approve() {
    if (!checkoutSession) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/checkout/${checkoutSession.id}/approve`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-checkout-token": checkoutSession.accessToken,
          },
          body: JSON.stringify({
            approvedTotalCents: checkoutSession.totalCents,
            idempotencyKey:
              browserApproval?.idempotencyKey || crypto.randomUUID(),
            browserProof: browserApproval?.browserSecret,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setMessage(`Sandbox order confirmed · ${data.order.id}`);
      setCheckoutSession(null);
      setCart([]);
      if (browserApproval)
        sessionStorage.removeItem("commerce_browser_approval");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Purchase failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`storefront store-${merchant.id}`}>
      <div className="store-head" style={{ background: merchant.accent }}>
        <nav className="store-local-nav" aria-label={`${merchant.name} storefront navigation`}><span>{merchant.id === "northline" ? "N / S" : merchant.id === "fieldwork" ? "FIELDWORK / GOODS" : "STILLFORM / STUDIO"}</span><a href="#catalog">Catalog</a><a href="#store-cart">Cart</a></nav>
        <span
          style={{
            fontSize: 11,
            letterSpacing: ".14em",
            textTransform: "uppercase",
          }}
        >
          Independent storefront / {merchant.id}
        </span>
        <h1>{merchant.name}</h1>
        <p>{merchant.tagline}</p>
        <small>{merchant.description}</small>
        {merchant.id === "fieldwork" && (
          <p className="store-protocol-status" role="status">
            {webMcpStatus}
          </p>
        )}
      </div>
      <main className="content">
        <div className="store-layout">
          <div id="catalog">
            <div className="section-head" style={{ marginTop: 0 }}>
              <h2>Catalog</h2>
              <small>{products.length} considered essentials</small>
            </div>
            <div className="product-grid">
              {products.map((p) => (
                <div className="panel product-card" key={p.id}>
                  <Image src={p.image} alt={p.name} width={600} height={450} />
                  <div className="product-card-body">
                    <h3>{p.name}</h3>
                    <p>{p.description}</p>
                    <small className="muted">Representative product image; variant color may differ.</small>
                    <strong>{formatMoney(p.priceCents)}</strong>
                    <div className="form-row">
                      <label htmlFor={`variant-${p.id}`}>Variant</label>
                      <select
                        id={`variant-${p.id}`}
                        value={variants[p.id] || p.variants[0].id}
                        onChange={(e) =>
                          setVariants({ ...variants, [p.id]: e.target.value })
                        }
                      >
                        {p.variants.map((v) => (
                          <option value={v.id} key={v.id}>
                            {v.color} / {v.size} · {v.inventory} in stock
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      className="btn primary"
                      disabled={
                        (p.variants.find(
                          (v) => v.id === (variants[p.id] || p.variants[0].id),
                        )?.inventory || 0) < 1
                      }
                      onClick={() => add(p)}
                    >
                      Add to cart
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <aside className="panel panel-pad store-cart" id="store-cart">
            <span className="eyebrow">Your cart</span>
            {cart.length ? (
              cart.map((item, i) => (
                <div className="cart-line" key={i}>
                  <span>{item.product.name}</span>
                  <strong>{formatMoney(item.product.priceCents)}</strong>
                </div>
              ))
            ) : (
              <p className="muted">Your cart is empty.</p>
            )}
            {cart.length > 0 && (
              <>
                <div className="cart-line">
                  <span>Shipping</span>
                  <strong>{formatMoney(merchant.shippingCents)}</strong>
                </div>
                <div className="cart-line">
                  <strong>Estimated total</strong>
                  <strong>
                    {formatMoney(
                      cart.reduce(
                        (n, i) => n + i.product.priceCents,
                        merchant.shippingCents,
                      ),
                    )}
                  </strong>
                </div>
                <button
                  className="btn primary"
                  style={{ width: "100%", marginTop: 16 }}
                  disabled={busy || Boolean(checkoutSession)}
                  onClick={checkout}
                >
                  Create sandbox checkout
                </button>
              </>
            )}
            {message && (
              <p role="status" className="muted" style={{ lineHeight: 1.5 }}>
                {message}
              </p>
            )}
            {checkoutSession && (
              <div
                style={{
                  borderTop: "1px solid var(--line)",
                  marginTop: 18,
                  paddingTop: 18,
                }}
              >
                <span className="eyebrow">Final quote</span>
                <div className="cart-line">
                  <span>Route</span>
                  <strong>{checkoutSession.protocol.toUpperCase()}</strong>
                </div>
                <div className="cart-line">
                  <span>Execution mode</span>
                  <strong>
                    {checkoutSession.executionMode.replaceAll("_", " ")}
                  </strong>
                </div>
                <div className="cart-line">
                  <span>Total · USD</span>
                  <strong>{formatMoney(checkoutSession.totalCents)}</strong>
                </div>
                <button
                  className="btn primary"
                  style={{ width: "100%", marginTop: 14 }}
                  disabled={busy}
                  onClick={approve}
                >
                  Explicitly approve sandbox purchase
                </button>
              </div>
            )}
            <p className="muted" style={{ fontSize: 11, marginTop: 20 }}>
              {merchant.returnDays} day returns · {merchant.deliveryDays} day
              estimated delivery
            </p>
            <Link
              href="/workspace"
              className="btn"
              style={{ marginTop: 12, width: "100%" }}
            >
              Open shopping workspace
            </Link>
          </aside>
        </div>
      </main>
    </div>
  );
}
