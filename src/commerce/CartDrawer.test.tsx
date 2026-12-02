import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CartDrawer } from "./CartDrawer";
import { useCommerce } from "./CommerceContext";
import { prepareAttempt, updateAttempt } from "./orderAttempt";
import type { CommerceProduct } from "./types";
import styles from "../styles.css?raw";

vi.mock("./CommerceContext", () => ({ useCommerce: vi.fn() }));

const mocked = vi.mocked(useCommerce);

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const raptor: CommerceProduct = {
  id: "raptor-plus",
  sku: "PSTRP41000",
  nombre: "Raptor+",
  categoria: "palas",
  subcategoria: "super-pro",
  precio: 345,
  disponible: true,
  imagenes: ["products/palas/RAPTOR+/RAPTOR1.3.webp"],
  gama: "",
  tipoJuego: "",
  forma: "",
  plano: "",
  peso: "",
  balance: "",
  ean: "",
  pagina: 17,
};

/* Lectura de la hoja de estilos del proyecto: permite fijar por prueba la
   jerarquía visual (tamaño del rótulo, del valor y del total) sin depender
   de un navegador. No modifica nada: sólo lee el archivo. */
function cssRuleFor(selector: string): string {
  const css = styles;
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const parts = match[1].split(",").map((part) => part.trim());
    if (parts.includes(selector)) return match[2];
  }
  throw new Error(`No hay regla CSS para ${selector}`);
}

function cssFontSizeRem(selector: string): number {
  const size = cssRuleFor(selector).match(/font-size:\s*([\d.]+)rem/);
  if (!size) throw new Error(`La regla ${selector} no declara font-size en rem`);
  return Number(size[1]);
}

function mockCommerce(overrides: Record<string, unknown> = {}) {
  mocked.mockReturnValue({
    cartOpen: true,
    setCartOpen: vi.fn(),
    setUiBusy: vi.fn(),
    presented: [],
    units: 0,
    total: 0,
    setQty: vi.fn(),
    removeFromCart: vi.fn(),
    clearCart: vi.fn(),
    cartNotices: [],
    dismissNotices: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useCommerce>);
}

describe("CartDrawer: banner de avisos", () => {
  it("conserva cantidades y finalizar pedido, muestra el subtotal disponible y omite el SKU vacío", () => {
    const setQty = vi.fn();
    mockCommerce({ presented: [
      { line: { productId: raptor.id, qty: 2 }, product: { ...raptor, precio: null, sku: "" }, subtotal: null },
      { line: { productId: "otro", qty: 1 }, product: { ...raptor, id: "otro", nombre: "Otro" }, subtotal: 345 },
    ], total: null, units: 3, setQty });
    render(<CartDrawer />);
    expect(document.querySelectorAll(".cart-line")).toHaveLength(2);
    /* La línea sin precio no inventa un importe: el total que se muestra es
       la suma de las líneas CON precio. */
    expect(document.querySelector(".cart-total")).toHaveTextContent("Subtotal con precios disponibles");
    expect(document.querySelector(".cart-total")).toHaveTextContent("345,00 $");
    expect(document.querySelectorAll(".cart-line-subtotal")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Pedido" })).not.toHaveTextContent("NaN");
    expect(screen.getByRole("button", { name: "Finalizar pedido" })).toBeEnabled();
    fireEvent.click(screen.getAllByRole("button", { name: "Agregar una unidad" })[0]);
    expect(setQty).toHaveBeenCalledWith(raptor.id, 3);
  });
  it("no muestra una fila SKU vacía para productos con precio", () => {
    mockCommerce({ presented: [{ line: { productId: raptor.id, qty: 1 }, product: { ...raptor, sku: "" }, subtotal: 345 }], total: 345, units: 1 });
    render(<CartDrawer />);
    expect(screen.getByRole("dialog", { name: "Pedido" })).not.toHaveTextContent("SKU");
    expect(screen.getByRole("button", { name: "Finalizar pedido" })).toBeEnabled();
  });
  it("agrupa varios cambios con título y detalle legible", () => {
    mockCommerce({
      cartNotices: [
        { type: "removed", productId: "eternal", name: "Eternal" },
        { type: "out-of-stock", productId: "raptor-plus", name: "Raptor+" },
      ],
    });
    render(<CartDrawer />);
    const banner = screen.getByRole("alert");
    expect(banner).toBeVisible();
    expect(banner).toHaveTextContent("Se actualizaron algunos productos de tu pedido.");
    expect(banner).toHaveTextContent("Eternal ya no está disponible y fue retirado del pedido.");
    expect(banner).toHaveTextContent("Raptor+ se quedó sin stock y fue retirado del pedido.");
  });

  it("un solo aviso se muestra sin título de grupo y se descarta", () => {
    const dismissNotices = vi.fn();
    mockCommerce({
      dismissNotices,
      cartNotices: [
        { type: "out-of-stock", productId: "raptor-plus", name: "Raptor+" },
      ],
    });
    render(<CartDrawer />);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByText("Se actualizaron algunos productos de tu pedido.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
    expect(dismissNotices).toHaveBeenCalledOnce();
  });

  it("sin avisos no hay banner", () => {
    mockCommerce({ cartNotices: [] });
    render(<CartDrawer />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("la cantidad no tiene tope de inventario ni mensajes de máximo", () => {
    const setQty = vi.fn();
    mockCommerce({
      setQty,
      units: 10,
      total: 3450,
      presented: [{ line: { productId: "raptor-plus", qty: 10 }, product: raptor, subtotal: 3450 }],
    });
    render(<CartDrawer />);
    const drawer = screen.getByRole("dialog", { name: "Pedido" });
    expect(drawer).not.toHaveTextContent(/Cantidad máxima disponible/);
    expect(drawer).not.toHaveTextContent(/Stock máximo/);
    expect(drawer).not.toHaveTextContent(/unidades disponibles/);
    const more = screen.getByRole("button", { name: "Agregar una unidad" });
    expect(more).toBeEnabled();
    expect(more.title).toBe("");
    fireEvent.click(more);
    expect(setQty).toHaveBeenCalledWith("raptor-plus", 11);
  });

  it("con carrito vacío resuelve el marcador completed al abrir checkout", () => {
    prepareAttempt(
      { name: "Santiago", legalName: "StarVie", email: "santi@example.com" },
      [{ productId: "raptor-plus", qty: 1 }], { channel: "public" });
    updateAttempt([{ productId: "raptor-plus", qty: 1 }], {
      orderId: "done-drawer", status: "completed", completed: true,
    });
    mockCommerce();
    render(<CartDrawer />);
    fireEvent.click(screen.getByRole("button", { name: "Consultar pedido" }));
    expect(localStorage.getItem("starvie-order-attempt-v2")).toBeNull();
    expect(sessionStorage.getItem("starvie-order-attempt-v2-session")).toBeNull();
    expect(screen.queryByText("N° done-drawer")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nombre y apellido *")).toBeEnabled();
    expect(screen.getByLabelText("Nombre y apellido *")).toHaveValue("");
  });
});

/* ══════════════════════════════════════════════════════════════════
 * Subtotal con los precios disponibles + cantidad total de unidades.
 * ══════════════════════════════════════════════════════════════════ */
describe("CartDrawer · importes y unidades del pedido", () => {
  const otro: CommerceProduct = { ...raptor, id: "otro", nombre: "Otro" };

  it("muestra el subtotal con los precios disponibles y aclara que no es el total definitivo", () => {
    mockCommerce({
      presented: [
        { line: { productId: raptor.id, qty: 2 }, product: { ...raptor, precio: null }, subtotal: null },
        { line: { productId: "otro", qty: 1 }, product: otro, subtotal: 345 },
      ],
      total: null,
      units: 3,
    });
    render(<CartDrawer />);
    const drawer = screen.getByRole("dialog", { name: "Pedido" });
    const total = document.querySelector(".cart-total") as HTMLElement;
    expect(drawer).toHaveTextContent("Subtotal con precios disponibles");
    /* Sólo la suma de las líneas CON precio: 345,00 (nunca 690,00). */
    expect(total.textContent?.replace(/\s+/g, " ")).toBe(
      "Subtotal con precios disponibles345,00 $",
    );
    expect(drawer).not.toHaveTextContent("690,00 $");
    /* Un precio ausente NO es precio cero. */
    expect(drawer).not.toHaveTextContent("0,00 $");
    expect(drawer).toHaveTextContent("No es el total definitivo");
    expect(drawer).toHaveTextContent("1 producto sin precio pendiente de confirmación");
  });

  it("sin ningún precio con importe indica que el importe está pendiente y no muestra sumas", () => {
    mockCommerce({
      presented: [
        { line: { productId: raptor.id, qty: 2 }, product: { ...raptor, precio: null }, subtotal: null },
      ],
      total: null,
      units: 2,
    });
    render(<CartDrawer />);
    const drawer = screen.getByRole("dialog", { name: "Pedido" });
    expect(drawer).toHaveTextContent("Importe pendiente de confirmación");
    expect(drawer).not.toHaveTextContent("$");
    /* Sin importes no hay fila de total. */
    expect(document.querySelector(".cart-total")).toBeNull();
  });

  it("con todos los precios muestra el total completo (comportamiento previo)", () => {
    mockCommerce({
      presented: [
        { line: { productId: raptor.id, qty: 3 }, product: raptor, subtotal: 1035 },
      ],
      total: 1035,
      units: 3,
    });
    render(<CartDrawer />);
    const total = document.querySelector(".cart-total");
    expect(total).toHaveTextContent("Total");
    expect(total).toHaveTextContent("1.035,00 $");
    expect(screen.getByRole("dialog", { name: "Pedido" }))
      .not.toHaveTextContent("Subtotal con precios disponibles");
  });

  it("muestra la cantidad total de unidades del pedido", () => {
    mockCommerce({
      presented: [
        { line: { productId: raptor.id, qty: 4 }, product: raptor, subtotal: 1380 },
        { line: { productId: "otro", qty: 4 }, product: otro, subtotal: 1380 },
      ],
      total: 2760,
      units: 8,
    });
    render(<CartDrawer />);
    const drawer = screen.getByRole("dialog", { name: "Pedido" });
    expect(drawer).toHaveTextContent("Unidades en total: 8");
    /* El detalle de cada línea se conserva. */
    expect(document.querySelectorAll(".qty-selector span")[0]).toHaveTextContent("4");
  });

  it("el bloque de unidades separa rótulo y valor y deja de ser una nota genérica", () => {
    mockCommerce({
      presented: [
        { line: { productId: raptor.id, qty: 4 }, product: raptor, subtotal: 1380 },
        { line: { productId: "otro", qty: 4 }, product: otro, subtotal: 1380 },
      ],
      total: 2760,
      units: 8,
    });
    render(<CartDrawer />);
    const units = document.querySelector(".cart-units") as HTMLElement | null;
    expect(units).not.toBeNull();
    /* Rótulo y valor son elementos propios: se pueden jerarquizar por CSS. */
    expect(units?.querySelector(".cart-units__label")?.textContent).toBe("Unidades en total:");
    expect(units?.querySelector(".cart-units__value")?.textContent).toBe("8");
    /* El texto funcional no cambia. */
    expect(units?.textContent?.replace(/\s+/g, " ")).toBe("Unidades en total: 8");
    /* No es la nota genérica compartida (.future-note): la unidad es un
       dato de primer nivel, un escalón debajo del total. */
    expect(units?.classList.contains("future-note")).toBe(false);
  });

  it("la jerarquía visual deja el valor de unidades un escalón debajo del total", () => {
    const label = cssFontSizeRem(".cart-units__label");
    const value = cssFontSizeRem(".cart-units__value");
    const total = cssFontSizeRem(".cart-total strong");
    /* El valor se lee más que el rótulo, pero no compite con el total. */
    expect(label).toBeLessThan(value);
    expect(value).toBeLessThan(total);
    /* La nota genérica compartida no se toca (el ajuste es local). */
    expect(cssFontSizeRem(".future-note")).toBe(0.69);
  });
});
