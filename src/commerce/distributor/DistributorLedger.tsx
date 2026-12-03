import { useId } from "react";
import { assetUrl, ProductImage } from "../../components/ProductImage";
import type { CommerceProduct, PresentedLine } from "../types";
import { formatAmountWithSymbol, roundToCents } from "./pricingDisplay";

export type QuotedAmounts = Readonly<Record<string, number | null>>;

export function isQuotedAmount(amount: number | null | undefined): amount is number {
  return amount != null && Number.isFinite(amount) && amount >= 0;
}

export function DistributorProductThumbnail({ product }: { product: CommerceProduct }) {
  const source = product.imagenes[0];
  return source ? <ProductImage key={source} className="distributor-ledger__photo"
    source={source} original={assetUrl(source)} thumbnail width={48} height={48}
    alt="" loading="lazy" decoding="async" /> : null;
}

export function DistributorLedger({ list, net, pending = "Precio pendiente" }: {
  list?: number | null;
  net?: number | null;
  pending?: string;
}) {
  const hasNet = isQuotedAmount(net);
  return (
    <dl className="distributor-ledger">
      <div className="distributor-ledger__list">
        <dt>Subtotal de lista</dt>{" "}
        <dd>{hasNet && isQuotedAmount(list) ? <span className="distributor-ledger__amount">{formatAmountWithSymbol(list)}</span>
          : <span className="distributor-ledger__pending">Pendiente de confirmación</span>}</dd>
      </div>
      <div className="distributor-ledger__net">
        <dt>Subtotal distribuidor</dt>{" "}
        <dd>{hasNet ? <span className="distributor-ledger__amount">{formatAmountWithSymbol(net)}</span>
          : <span className="distributor-ledger__pending">{pending}</span>}</dd>
      </div>
    </dl>
  );
}

export function DistributorPricingSummary({ presented, listByProduct, netByProduct, compact = false }: {
  presented: PresentedLine[];
  listByProduct?: QuotedAmounts;
  netByProduct?: QuotedAmounts;
  compact?: boolean;
}) {
  const headingId = useId();
  const excluded: Pick<PresentedLine, "line" | "product">[] = [];
  let net = 0;
  let list = 0;
  let listComplete = true;
  for (const { line, product } of presented) {
    const netAmount = netByProduct?.[line.productId];
    if (!isQuotedAmount(netAmount)) {
      excluded.push({ line, product });
      continue;
    }
    net += netAmount;
    const listAmount = listByProduct?.[line.productId];
    if (isQuotedAmount(listAmount)) list += listAmount;
    else listComplete = false;
  }
  const quoted = presented.length - excluded.length;
  const netTotal = roundToCents(net);
  const state = !quoted || !isQuotedAmount(netTotal) ? "pending" : excluded.length ? "partial" : "full";
  if (compact) {
    return (
      <section className="distributor-pricing-summary" aria-label="Subtotales del pedido" data-pricing-state={state}>
        <DistributorLedger list={listComplete ? roundToCents(list) : null}
          net={state === "pending" ? null : netTotal} pending="Pendiente de confirmación" />
      </section>
    );
  }
  return (
    <section className="distributor-pricing-summary" aria-labelledby={headingId} data-pricing-state={state}>
      <h3 id={headingId}>{state === "full" ? "Subtotales del pedido" : state === "partial"
        ? "Subtotal de productos cotizados" : "Subtotales no disponibles"}</h3>
      {state === "pending" ? <p>Importe pendiente de confirmación.</p> : (
        <>
          <p>{quoted} de {presented.length} productos cotizados{state === "partial" ? " · no incluye precios pendientes" : ""}</p>
          <DistributorLedger list={listComplete ? roundToCents(list) : null} net={netTotal} />
          {state === "partial" ? <p>No es el total definitivo del pedido.</p> : null}
        </>
      )}
      {excluded.length > 0 ? (
        <div className="distributor-pricing-summary__excluded">
          <h4>No incluido en el subtotal</h4>
          <ul>{excluded.map(({ line, product }) => <li key={line.productId}>{product.nombre} × {line.qty}</li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}
