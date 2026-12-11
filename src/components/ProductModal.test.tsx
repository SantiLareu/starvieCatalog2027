import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ProductModal, assetUrl } from "./ProductModal";
import { MOBILE_PILOT_QUERY } from "./mobile/mobilePilot";
import { DistributorProvider } from "../commerce/distributor/DistributorContext";
import type { CommerceProduct } from "../commerce/types";

afterEach(() => cleanup());

const raptor: CommerceProduct = {
  id: "raptor-plus",
  sku: "PSTRP41000",
  nombre: "Raptor+",
  categoria: "palas",
  subcategoria: "super-pro",
  precio: 320,
  disponible: true,
  imagenes: ["products/palas/RAPTOR+/RAPTOR1.3.webp"],
  gama: "Super Pro · Profesional y semi pro",
  tipoJuego: "Versátil",
  forma: "Lágrima",
  plano: "3D Carbon",
  peso: "350–370 g",
  balance: "Medio",
  ean: "8436612942025",
  pagina: 17,
};

const props = {
  product: raptor,
  pageSrc: "/catalog/pages/page-17.webp",
  pageNumber: 17,
  cartQty: 0,
  onAdd: vi.fn(),
  onClose: vi.fn(),
};

describe("ProductModal comercial", () => {
  it.each([true, false])("aísla eventos globales del libro sólo en portrait phone (matches=%s)", matches => {
    const media = vi.spyOn(window, "matchMedia").mockReturnValue({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    const bookMouseMove = vi.fn();
    const bookTouchMove = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("mousemove", bookMouseMove);
    window.addEventListener("touchmove", bookTouchMove, { passive: false });
    try {
      render(<ProductModal {...props} />);
      const spec = screen.getByText("Tipo de juego");
      fireEvent.mouseMove(spec);
      const touchMove = new Event("touchmove", { bubbles: true, cancelable: true });
      fireEvent(spec, touchMove);
      expect(bookMouseMove).toHaveBeenCalledTimes(matches ? 0 : 1);
      expect(bookTouchMove).toHaveBeenCalledTimes(matches ? 0 : 1);
      expect(touchMove.defaultPrevented).toBe(!matches);
      expect(media).toHaveBeenCalledWith("(max-width: 599px) and (orientation: portrait)");
    } finally {
      window.removeEventListener("mousemove", bookMouseMove);
      window.removeEventListener("touchmove", bookTouchMove);
      media.mockRestore();
    }
  });

  it.each([null, 0])("precio %s: muestra ficha sin precio/SKU pero permite pedir", precio => {
    const onAdd = vi.fn();
    render(<ProductModal {...props} product={{ ...raptor, precio, sku: "", ean: "" }} onAdd={onAdd} />);
    const dialog = screen.getByRole("dialog", { name: "Raptor+" });
    expect(dialog).toBeVisible();
    expect(dialog).not.toHaveTextContent(/NaN|\$|SKU|Consultar precio/);
    expect(screen.queryByText("Precio")).toBeNull();
    expect(screen.queryByText("Referencia")).toBeNull();
    expect(screen.getByRole("group", { name: "Cantidad" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Agregar una unidad" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledWith(2);
  });

  it("SKU pendiente no impide comprar si existe precio; EAN no lleva separador inicial", () => {
    const onAdd = vi.fn();
    render(<ProductModal {...props} product={{ ...raptor, sku: "" }} onAdd={onAdd} />);
    expect(screen.queryByText("Referencia")).toBeNull();
    expect(screen.queryByText(/SKU/)).toBeNull();
    expect(screen.getByText(`EAN ${raptor.ean}`)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledWith(1);
  });
  it("muestra precio, disponibilidad e imágenes desde el catálogo y agrega al pedido", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<ProductModal {...props} onAdd={onAdd} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Raptor+" })).toBeVisible();
    expect(screen.getByText("$ 320")).toBeVisible();
    expect(screen.getByText("Con stock")).toBeVisible();
    expect(screen.getByRole("button", { name: "Agregar al pedido" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Agregar una unidad" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledWith(2);
    expect(onClose).toHaveBeenCalled();
  });

  it("no muestra el número de página en la ficha", () => {
    render(<ProductModal {...props} />);
    expect(screen.queryByText("Pág. 17")).toBeNull();
  });

  it("disponible=false: visible con Sin stock pero no comprable", () => {
    render(<ProductModal {...props} product={{ ...raptor, disponible: false }} />);
    expect(screen.getByRole("dialog", { name: "Raptor+" })).toBeVisible();
    expect(screen.getAllByText("Sin stock").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Sin stock" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Agregar al pedido" })).toBeNull();
  });

  it("la cantidad puede superar 6, 8 y 10 sin tope de inventario", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<ProductModal {...props} product={{ ...raptor }} cartQty={0} onAdd={onAdd} onClose={onClose} />);
    const more = screen.getByRole("button", { name: "Agregar una unidad" });
    const qtyGroup = screen.getByRole("group", { name: "Cantidad" });
    for (let expected = 2; expected <= 12; expected += 1) {
      expect(more).toBeEnabled();
      fireEvent.click(more);
      expect(qtyGroup).toHaveTextContent(String(expected));
    }
    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledWith(12);
  });

  it("no muestra mensajes de cantidad máxima ni topes", () => {
    render(<ProductModal {...props} product={{ ...raptor }} cartQty={6} />);
    const dialog = screen.getByRole("dialog", { name: "Raptor+" });
    expect(dialog).not.toHaveTextContent(/Cantidad máxima disponible/);
    expect(dialog).not.toHaveTextContent(/Stock máximo/);
    expect(dialog).not.toHaveTextContent(/unidades disponibles/);
    expect(screen.getByRole("button", { name: "Agregar una unidad" })).toBeEnabled();
  });

  it("se cierra con Escape", () => {
    const onClose = vi.fn();
    render(<ProductModal {...props} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("navega la galería con botones y teclado, respetando los extremos", () => {
    render(
      <ProductModal
        {...props}
        product={{
          ...raptor,
          imagenes: [
            "products/palas/RAPTOR+/front.webp",
            "products/palas/RAPTOR+/side.webp",
            "products/palas/RAPTOR+/back.webp",
          ],
        }}
      />,
    );

    const previous = screen.getByRole("button", { name: "Imagen anterior" });
    const next = screen.getByRole("button", { name: "Imagen siguiente" });
    expect(previous).toBeDisabled();
    expect(next).toBeEnabled();
    expect(screen.getByAltText(/imagen 1 de 3/)).toBeVisible();

    fireEvent.click(next);
    expect(screen.getByAltText(/imagen 2 de 3/)).toBeVisible();
    expect(previous).toBeEnabled();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByAltText(/imagen 3 de 3/)).toBeVisible();
    expect(next).toBeDisabled();

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByAltText(/imagen 2 de 3/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver imagen 2" })).toHaveAttribute("aria-pressed", "true");
  });

  it("expone controles accesibles y respeta zoom 1×–4×, reducción y reset", () => {
    render(<ProductModal {...props} />);
    const viewport = document.querySelector(".product-image-viewport");
    const zoomInButton = screen.getByRole("button", { name: "Acercar imagen" });
    const zoomOutButton = screen.getByRole("button", { name: "Alejar imagen" });
    const resetButton = screen.getByRole("button", { name: "Restablecer zoom" });

    expect(viewport).toHaveAttribute("data-zoom", "1.00");
    expect(zoomOutButton).toBeDisabled();
    expect(resetButton).toBeDisabled();

    fireEvent.click(zoomInButton);
    expect(viewport).toHaveAttribute("data-zoom", "1.50");
    expect(zoomOutButton).toBeEnabled();
    expect(resetButton).toHaveTextContent("1.5×");

    fireEvent.click(zoomOutButton);
    expect(viewport).toHaveAttribute("data-zoom", "1.00");
    fireEvent.click(zoomOutButton);
    expect(viewport).toHaveAttribute("data-zoom", "1.00");

    for (let step = 0; step < 8; step += 1) fireEvent.click(zoomInButton);
    expect(viewport).toHaveAttribute("data-zoom", "4.00");
    expect(zoomInButton).toBeDisabled();
    fireEvent.click(zoomInButton);
    expect(viewport).toHaveAttribute("data-zoom", "4.00");

    fireEvent.click(resetButton);
    expect(viewport).toHaveAttribute("data-zoom", "1.00");
    expect(resetButton).toHaveTextContent("1×");
  });

  it("resetea zoom y pan al cambiar imagen y conserva los atajos de teclado", () => {
    render(
      <ProductModal
        {...props}
        product={{
          ...raptor,
          imagenes: ["products/palas/RAPTOR+/front.webp", "products/palas/RAPTOR+/back.webp"],
        }}
      />,
    );
    const viewport = document.querySelector(".product-image-viewport");
    fireEvent.keyDown(window, { key: "+" });
    fireEvent.keyDown(window, { key: "+" });
    expect(viewport).toHaveAttribute("data-zoom", "2.00");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByAltText(/imagen 2 de 2/)).toBeVisible();
    expect(viewport).toHaveAttribute("data-zoom", "1.00");

    fireEvent.click(screen.getByRole("button", { name: "Acercar imagen" }));
    fireEvent.click(screen.getByRole("button", { name: "Ver imagen 1" }));
    expect(screen.getByAltText(/imagen 1 de 2/)).toBeVisible();
    expect(viewport).toHaveAttribute("data-zoom", "1.00");

    fireEvent.keyDown(window, { key: "=" });
    expect(viewport).toHaveAttribute("data-zoom", "1.50");
    fireEvent.keyDown(window, { key: "-" });
    expect(viewport).toHaveAttribute("data-zoom", "1.00");
    fireEvent.keyDown(window, { key: "+" });
    fireEvent.keyDown(window, { key: "0" });
    expect(viewport).toHaveAttribute("data-zoom", "1.00");
  });

  it("soporta más de cuatro imágenes sin limitar miniaturas, flechas, teclado ni zoom", () => {
    const imagenes = Array.from(
      { length: 8 },
      (_, index) => `products/palas/RAPTOR+/detail-${index + 1}.webp`,
    );
    render(<ProductModal {...props} product={{ ...raptor, imagenes }} />);

    const thumbnails = screen.getAllByRole("button", { name: /Ver imagen \d+/ });
    const viewport = document.querySelector(".product-image-viewport");
    expect(thumbnails).toHaveLength(8);

    fireEvent.click(screen.getByRole("button", { name: "Ver imagen 7" }));
    expect(screen.getByAltText(/imagen 7 de 8/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Acercar imagen" }));
    expect(viewport).toHaveAttribute("data-zoom", "1.50");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByAltText(/imagen 8 de 8/)).toBeVisible();
    expect(viewport).toHaveAttribute("data-zoom", "1.00");
    expect(screen.getByRole("button", { name: "Imagen siguiente" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Imagen anterior" }));
    expect(screen.getByAltText(/imagen 7 de 8/)).toBeVisible();
  });

  it("disponible: clase semántica verde", () => {
    // El modal usa un portal: se consulta document, no container.
    render(<ProductModal {...props} />);
    const line = document.querySelector(".stock-line");
    expect(line?.querySelector(".in-stock")?.textContent).toBe("Con stock");
    expect(line?.querySelector(".out-of-stock")).toBeNull();
  });

  it("no disponible: clase semántica roja", () => {
    render(<ProductModal {...props} product={{ ...raptor, disponible: false }} />);
    expect(document.querySelector(".stock-line .out-of-stock")?.textContent).toBe("Sin stock");
    expect(document.querySelector(".stock-line .in-stock")).toBeNull();
  });
});

describe("ProductModal genérico (no palas)", () => {
  const paletero: CommerceProduct = {
    id: "tour-bag",
    sku: "PSTTB00100",
    nombre: "Tour Bag",
    categoria: "bolsos",
    subcategoria: "paleteros",
    precio: 120,
    disponible: true,
    imagenes: ["products/bolsos/TOUR BAG/Negro/frontal.jpeg"],
    gama: "",
    tipoJuego: "",
    forma: "",
    plano: "",
    peso: "",
    balance: "",
    ean: "",
    pagina: 30,
  };

  it("muestra nombre, SKU, precio y compra sin bloques técnicos vacíos", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(
      <ProductModal
        product={paletero}
        pageSrc="/catalog/pages/page-30.webp"
        pageNumber={30}
        cartQty={0}
        onAdd={onAdd}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Tour Bag" });
    expect(dialog).toBeVisible();
    expect(screen.getByText("$ 120")).toBeVisible();
    expect(screen.getByText("Con stock")).toBeVisible();
    expect(screen.getByText("PSTTB00100", { selector: "dd" })).toBeVisible();
    // Sin campos técnicos de pala: ningún bloque vacío ni etiqueta huérfana.
    expect(dialog).not.toHaveTextContent("Tipo de juego");
    expect(dialog).not.toHaveTextContent("Forma");
    expect(dialog).not.toHaveTextContent("Plano");
    expect(dialog).not.toHaveTextContent("Peso");
    expect(dialog).not.toHaveTextContent("Balance");
    expect(screen.getByRole("button", { name: "Agregar al pedido" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalled();
  });

  it("un accesorio no disponible se ve pero no se puede agregar", () => {
    render(
      <ProductModal
        {...props}
        product={{ ...paletero, id: "llavero", nombre: "Llavero", disponible: false, imagenes: [] }}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Llavero" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Sin stock" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Agregar al pedido" })).toBeNull();
  });
});

describe("bloque de precio del modal", () => {
  const SESSION = {
    ok: true,
    authenticated: true,
    discountPercent: 20,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    sessionId: "Zk3vJ8xQ1nT5pR7wY2bA",
  };

  function json(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  function quote(productId: string, listUnitPrice: number, netUnitPrice: number | null) {
    return json({
      ok: true,
      currency: "ARS",
      discountPercent: 20,
      lines: [{ productId, qty: 1, listUnitPrice, netUnitPrice, netSubtotal: netUnitPrice }],
      listTotal: listUnitPrice,
      netTotal: netUnitPrice,
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("el visitante ve sólo PRECIO LISTA, con el símbolo pegado al importe", () => {
    render(<ProductModal {...props} />);
    expect(screen.getByText("Precio lista")).toBeVisible();
    // Símbolo e importe en el mismo texto: nunca separados.
    expect(screen.getByText("$ 320")).toBeVisible();
    expect(screen.queryByText("Precio distribuidor")).toBeNull();
    expect(screen.queryByText(/descuento/)).toBeNull();
    // Un visitante ve UNA sola etiqueta: la de precio lista.
    expect(document.querySelectorAll(".product-prices small")).toHaveLength(1);
    expect(document.querySelector(".product-prices small")!.textContent).toBe("Precio lista");
    expect(document.querySelectorAll(".product-price__discount")).toHaveLength(0);
  });

  it("la disponibilidad es un bloque propio, fuera del bloque de precio", () => {
    render(<ProductModal {...props} />);
    const prices = document.querySelector(".product-prices")!;
    expect(prices).not.toBeNull();
    expect(prices.querySelector(".stock-line")).toBeNull();
    expect(document.querySelector(".product-details > .stock-line")).not.toBeNull();
  });

  it("sin precio vivo no hay bloque de precio ni símbolo de moneda", () => {
    render(<ProductModal {...props} product={{ ...raptor, precio: null }} />);
    expect(screen.queryByText("Precio lista")).toBeNull();
    expect(document.querySelector(".product-prices")!.textContent).not.toContain("$");
  });

  it("el distribuidor ve PRECIO DISTRIBUIDOR con el neto del servidor y la etiqueta de descuento", async () => {
    vi.stubEnv("VITE_DISTRIBUTOR_API_BASE_URL", "http://127.0.0.1:9999");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/api/distributor/session")) return json(SESSION);
      if (url.includes("/api/distributor/quote")) return quote(raptor.id, 320, 256);
      throw new Error(`fetch inesperado: ${url}`);
    }));

    render(
      <DistributorProvider>
        <ProductModal {...props} />
      </DistributorProvider>,
    );

    await waitFor(() => expect(screen.getByText("$ 256")).toBeVisible());
    expect(screen.getByText("Precio distribuidor")).toBeVisible();
    // Signo menos tipográfico (U+2212), como en el prototipo aprobado.
    expect(screen.getByText("\u221220%")).toBeVisible();
    // El neto es EXACTAMENTE el del servidor: 320 − 20% sería 256,00.
    expect(screen.queryByText("$ 256,00")).toBeNull();
  });

  it("el porcentaje de la etiqueta sale de la cotización del servidor, no de la sesión", async () => {
    vi.stubEnv("VITE_DISTRIBUTOR_API_BASE_URL", "http://127.0.0.1:9999");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/api/distributor/session")) return json(SESSION);
      if (url.includes("/api/distributor/quote")) {
        // La cotización vigente autoriza 30%: eso es lo que se muestra.
        return json({
          ok: true,
          currency: "ARS",
          discountPercent: 30,
          lines: [{ productId: raptor.id, qty: 1, listUnitPrice: 320, netUnitPrice: 224, netSubtotal: 224 }],
          listTotal: 320,
          netTotal: 224,
        });
      }
      throw new Error(`fetch inesperado: ${url}`);
    }));

    render(
      <DistributorProvider>
        <ProductModal {...props} />
      </DistributorProvider>,
    );

    await waitFor(() => expect(screen.getByText("$ 224")).toBeVisible());
    expect(screen.getByText("\u221230%")).toBeVisible();
    expect(screen.queryByText("\u221220%")).toBeNull();
  });

  it("el importe se publica como una caja atómica: un solo nodo de texto con el símbolo y los dígitos", () => {
    render(<ProductModal {...props} product={{ ...raptor, precio: 1234567.89 }} />);
    const amount = document.querySelector(".product-price__amount")!;
    // El importe COMPLETO en un único nodo de texto: el navegador no puede
    // separarlo ni partirlo (S2: símbolo $ siempre junto al importe).
    expect(amount.textContent).toBe("$ 1.234.567,89");
    expect(amount.childNodes).toHaveLength(1);
    expect(amount.childNodes[0].nodeType).toBe(Node.TEXT_NODE);
    // El rótulo y la etiqueta son elementos APARTE: pueden bajar de línea
    // enteros si el importe no entra, sin tocar el número.
    const price = document.querySelector(".product-price")!;
    expect(price.querySelector("small")!.textContent).toBe("Precio lista");
    expect(amount.parentElement).toBe(price);
  });

  it("una cotización pendiente no presenta ningún importe como precio final", async () => {
    vi.stubEnv("VITE_DISTRIBUTOR_API_BASE_URL", "http://127.0.0.1:9999");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/api/distributor/session")) return json(SESSION);
      if (url.includes("/api/distributor/quote")) return quote(raptor.id, 320, null);
      throw new Error(`fetch inesperado: ${url}`);
    }));

    render(
      <DistributorProvider>
        <ProductModal {...props} />
      </DistributorProvider>,
    );

    await waitFor(() => expect(screen.getByText("A confirmar")).toBeVisible());
    expect(screen.getByText("$ 320")).toBeVisible();
    expect(screen.queryByText("\u221220%")).toBeNull();
    // Sin etiqueta de descuento: una cotización pendiente no anuncia nada.
    expect(document.querySelectorAll(".product-price__discount")).toHaveLength(0);
    expect(document.querySelectorAll(".product-price__amount")).toHaveLength(1);
  });
});

/** Teléfono vertical simulado (consulta real del breakpoint) y movimiento reducido configurable. */
function mockPhone({ mobile = true, reduced = true } = {}) {
  const state = { mobile, reduced };
  const listeners = new Set<() => void>();
  const spy = vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    get matches() {
      if (query === MOBILE_PILOT_QUERY) return state.mobile;
      if (query.includes("prefers-reduced-motion")) return state.reduced;
      return false;
    },
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    dispatchEvent: () => true,
  }) as unknown as MediaQueryList);
  return {
    restore: () => spy.mockRestore(),
    rotate(nextMobile: boolean) {
      state.mobile = nextMobile;
      act(() => listeners.forEach(listener => listener()));
    },
  };
}

function touch(target: Element, type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel", pointerId: number, x: number, y: number) {
  fireEvent[type](target, { pointerId, pointerType: "touch", isPrimary: pointerId === 1, clientX: x, clientY: y, button: 0 });
}

/** jsdom has no HTMLImageElement.decode: the viewer's original stays pending, the optimized photo stays shown. */
function pendingImageDecode() {
  const proto = HTMLImageElement.prototype as { decode?: () => Promise<void> };
  const own = Object.getOwnPropertyDescriptor(proto, "decode");
  proto.decode = () => new Promise<void>(() => {});
  onTestFinished(() => {
    if (own) Object.defineProperty(proto, "decode", own);
    else delete proto.decode;
  });
}

function drag(target: Element, pointerId: number, from: [number, number], to: [number, number]) {
  touch(target, "pointerDown", pointerId, ...from);
  for (let step = 1; step <= 4; step += 1) {
    touch(target, "pointerMove", pointerId, from[0] + (to[0] - from[0]) * step / 4, from[1] + (to[1] - from[1]) * step / 4);
  }
  touch(target, "pointerUp", pointerId, ...to);
}

describe("ProductModal mobile: miniaturas y visor a pantalla completa", () => {
  const threeImages = {
    ...raptor,
    imagenes: [
      "products/palas/RAPTOR+/front.webp",
      "products/palas/RAPTOR+/side.webp",
      "products/palas/RAPTOR+/back.webp",
    ],
  };
  let phone: ReturnType<typeof mockPhone> | null = null;
  afterEach(() => {
    phone?.restore();
    phone = null;
  });

  const hero = (position: number, total = 3) =>
    screen.getByRole("button", { name: `Ampliar Raptor+, imagen ${position} de ${total}` });
  const viewer = () => screen.getByRole("dialog", { name: "Visor de imágenes: Raptor+" });
  const stage = () => viewer().querySelector(".product-lightbox__stage")!;

  it("la ficha muestra la foto como botón que abre el visor y una fila propia de miniaturas, sin zoom ni flechas en la ficha", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    const sheet = screen.getByRole("dialog", { name: "Raptor+" });
    expect(hero(1)).toHaveAttribute("aria-haspopup", "dialog");
    expect(sheet.querySelector(".product-main-image")).toContainElement(hero(1));
    expect(screen.queryByRole("button", { name: "Acercar imagen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Imagen siguiente" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Visor ampliable de la imagen del producto" })).toBeNull();
    const rail = screen.getByRole("group", { name: "Imágenes del producto" });
    expect(rail.parentElement).toBe(sheet.querySelector(".product-visual"));
    expect(sheet.querySelector(".product-main-image")!.contains(rail)).toBe(false);
    expect(screen.getAllByRole("button", { name: /Ver imagen \d/ })).toHaveLength(3);
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
  });

  it("tocar la foto abre un visor oscuro sin información comercial, con contador, flechas, zoom y Cerrar enfocado", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    fireEvent.click(hero(1));
    const lightbox = viewer();
    expect(lightbox).toHaveAttribute("aria-modal", "true");
    expect(lightbox).toHaveTextContent("01 / 03");
    expect(lightbox).not.toHaveTextContent(/\$|Precio|Agregar al pedido|Con stock|SKU|EAN|Cantidad/);
    expect(screen.getByRole("button", { name: "Imagen anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Imagen siguiente" })).toBeEnabled();
    expect(screen.getByRole("group", { name: "Controles de zoom" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cerrar visor" })).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Raptor+", hidden: true })).toHaveAttribute("inert");
    expect(lightbox.closest(".modal-backdrop")).toBeNull();
    expect(lightbox.querySelector('img[alt="Raptor+, imagen 1 de 3"]')).not.toBeNull();
  });

  it("al cerrar conserva la foto elegida y la cantidad; Escape cierra sólo el visor y el foco vuelve a la foto", () => {
    phone = mockPhone();
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<ProductModal {...props} product={threeImages} onAdd={onAdd} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Agregar una unidad" }));
    fireEvent.click(screen.getByRole("button", { name: "Ver imagen 2" }));
    fireEvent.click(hero(2));
    expect(viewer()).toHaveTextContent("02 / 03");
    fireEvent.click(screen.getByRole("button", { name: "Imagen siguiente" }));
    expect(viewer()).toHaveTextContent("03 / 03");
    fireEvent.keyDown(screen.getByRole("button", { name: "Cerrar visor" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(hero(3)).toHaveFocus();
    expect(screen.getByRole("button", { name: "Ver imagen 3" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("dialog", { name: "Raptor+" })).not.toHaveAttribute("inert");
    expect(screen.getByRole("group", { name: "Cantidad" })).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("button", { name: "Agregar al pedido" }));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("Cerrar vuelve a la ficha y el foco queda atrapado dentro del visor mientras está abierto", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    fireEvent.click(hero(1));
    const close = screen.getByRole("button", { name: "Cerrar visor" });
    const focusables = [...viewer().querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    expect(focusables.at(-1)).toBe(close);
    fireEvent.keyDown(close, { key: "Tab" });
    expect(focusables[0]).toHaveFocus();
    fireEvent.keyDown(focusables[0], { key: "Tab", shiftKey: true });
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(hero(1)).toHaveFocus();
  });

  it("el zoom del visor reutiliza los pasos 1×–4× de la ficha y se reinicia al cambiar de foto", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    fireEvent.click(hero(1));
    expect(stage()).toHaveAttribute("data-zoom", "1.00");
    expect(screen.getByRole("button", { name: "Alejar imagen" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Acercar imagen" }));
    expect(stage()).toHaveAttribute("data-zoom", "1.50");
    expect(screen.getByRole("button", { name: "Restablecer zoom" })).toHaveTextContent("1.5×");
    fireEvent.keyDown(screen.getByRole("button", { name: "Cerrar visor" }), { key: "+" });
    expect(stage()).toHaveAttribute("data-zoom", "2.00");
    for (let step = 0; step < 6; step += 1) fireEvent.click(screen.getByRole("button", { name: "Acercar imagen" }));
    expect(stage()).toHaveAttribute("data-zoom", "4.00");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(viewer()).toHaveTextContent("02 / 03");
    expect(stage()).toHaveAttribute("data-zoom", "1.00");
  });

  it("gestos del visor: swipe a 1× cambia la foto; con zoom arrastra; el pellizco no cambia de foto; doble toque alterna 2×/1×", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    fireEvent.click(hero(1));
    drag(stage(), 1, [220, 300], [150, 306]);
    expect(viewer()).toHaveTextContent("02 / 03");
    drag(stage(), 1, [150, 300], [220, 296]);
    expect(viewer()).toHaveTextContent("01 / 03");
    drag(stage(), 1, [200, 300], [170, 300]);
    expect(viewer()).toHaveTextContent("01 / 03");

    touch(stage(), "pointerDown", 1, 160, 300);
    touch(stage(), "pointerDown", 2, 200, 300);
    touch(stage(), "pointerMove", 1, 100, 300);
    touch(stage(), "pointerMove", 2, 260, 300);
    touch(stage(), "pointerUp", 1, 100, 300);
    touch(stage(), "pointerUp", 2, 260, 300);
    expect(Number(stage().getAttribute("data-zoom"))).toBeGreaterThan(1);
    expect(viewer()).toHaveTextContent("01 / 03");
    drag(stage(), 1, [260, 300], [120, 300]);
    expect(viewer()).toHaveTextContent("01 / 03");

    fireEvent.click(screen.getByRole("button", { name: "Restablecer zoom" }));
    expect(stage()).toHaveAttribute("data-zoom", "1.00");
    drag(stage(), 1, [200, 300], [200, 300]);
    drag(stage(), 1, [202, 302], [202, 302]);
    expect(stage()).toHaveAttribute("data-zoom", "2.00");
    expect(viewer()).toHaveTextContent("01 / 03");
    drag(stage(), 1, [200, 300], [200, 300]);
    drag(stage(), 1, [200, 300], [200, 300]);
    expect(stage()).toHaveAttribute("data-zoom", "1.00");
    expect(screen.getByRole("dialog", { name: /Visor de imágenes/ })).toBeVisible();
  });

  it("en la ficha: deslizar la foto cambia de imagen sin abrir el visor; un pellizco no abre; un toque sí", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    drag(hero(1), 1, [240, 200], [170, 204]);
    fireEvent.click(hero(2), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Ver imagen 2" })).toHaveAttribute("aria-pressed", "true");

    touch(hero(2), "pointerDown", 1, 150, 200);
    touch(hero(2), "pointerDown", 2, 210, 200);
    touch(hero(2), "pointerMove", 1, 120, 200);
    touch(hero(2), "pointerUp", 1, 120, 200);
    touch(hero(2), "pointerUp", 2, 230, 200);
    fireEvent.click(hero(2), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();

    touch(hero(2), "pointerDown", 1, 150, 200);
    touch(hero(2), "pointerCancel", 1, 150, 260);
    fireEvent.click(hero(2), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();

    drag(hero(2), 1, [150, 200], [153, 204]);
    fireEvent.click(hero(2), { detail: 1 });
    expect(viewer()).toHaveTextContent("02 / 03");
  });

  it("un toque que queda a medias al girar a horizontal no bloquea la foto: al volver, el siguiente toque abre el visor y el pellizco sigue sin abrir", () => {
    phone = mockPhone();
    pendingImageDecode();
    render(<ProductModal {...props} product={threeImages} />);
    touch(hero(1), "pointerDown", 1, 150, 200);
    touch(hero(1), "pointerMove", 1, 120, 201);
    phone.rotate(false);
    expect(screen.queryByRole("button", { name: /Ampliar/ })).toBeNull();
    phone.rotate(true);

    // The first finger may still rest on the screen (non-primary new pointer): a fresh tap on the new photo opens.
    touch(hero(1), "pointerDown", 2, 160, 210);
    touch(hero(1), "pointerUp", 2, 161, 211);
    fireEvent.click(hero(1), { detail: 1 });
    expect(viewer()).toHaveTextContent("01 / 03");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar visor" }));
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();

    touch(hero(1), "pointerDown", 3, 150, 200);
    touch(hero(1), "pointerDown", 4, 210, 200);
    touch(hero(1), "pointerUp", 3, 150, 200);
    touch(hero(1), "pointerUp", 4, 210, 200);
    fireEvent.click(hero(1), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Ver imagen 1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("un deslizamiento que pierde la captura o se cancela termina ahí: no cambia de foto, su clic tardío no abre y el siguiente toque sí", () => {
    phone = mockPhone();
    pendingImageDecode();
    render(<ProductModal {...props} product={threeImages} />);
    touch(hero(1), "pointerDown", 1, 240, 200);
    touch(hero(1), "pointerMove", 1, 200, 201);
    expect(hero(1)).toHaveAttribute("data-dragging");
    fireEvent.lostPointerCapture(hero(1), { pointerId: 1, pointerType: "touch" });
    expect(hero(1)).not.toHaveAttribute("data-dragging");
    expect(hero(1).style.getPropertyValue("--product-hero-drag")).toBe("");
    touch(hero(1), "pointerUp", 1, 150, 201);
    fireEvent.click(hero(1), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Ver imagen 1" })).toHaveAttribute("aria-pressed", "true");

    touch(hero(1), "pointerDown", 2, 160, 210);
    touch(hero(1), "pointerUp", 2, 160, 210);
    fireEvent.click(hero(1), { detail: 1 });
    expect(viewer()).toHaveTextContent("01 / 03");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar visor" }));

    touch(hero(1), "pointerDown", 3, 150, 200);
    touch(hero(1), "pointerCancel", 3, 150, 260);
    fireEvent.click(hero(1), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    touch(hero(1), "pointerDown", 4, 160, 210);
    touch(hero(1), "pointerUp", 4, 160, 210);
    fireEvent.click(hero(1), { detail: 1 });
    expect(viewer()).toHaveTextContent("01 / 03");
  });

  it("girar a horizontal con el visor abierto lo desmonta y devuelve la ficha original intacta", () => {
    phone = mockPhone();
    render(<ProductModal {...props} product={threeImages} />);
    fireEvent.click(hero(1));
    expect(viewer()).toBeVisible();
    phone.rotate(false);
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Raptor+" })).not.toHaveAttribute("inert");
    expect(screen.getByRole("group", { name: "Visor ampliable de la imagen del producto" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Acercar imagen" })).toBeVisible();
  });

  it("desktop conserva el visor ampliable original: sin botón Ampliar y el clic hace zoom, no abre el visor", () => {
    phone = mockPhone({ mobile: false });
    render(<ProductModal {...props} product={threeImages} />);
    expect(screen.queryByRole("button", { name: /Ampliar/ })).toBeNull();
    const viewport = screen.getByRole("group", { name: "Visor ampliable de la imagen del producto" });
    fireEvent.click(viewport);
    expect(viewport).toHaveAttribute("data-zoom", "2.00");
    expect(screen.queryByRole("dialog", { name: /Visor de imágenes/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Imagen siguiente" })).toBeEnabled();
    expect(document.querySelector(".product-hero-chip, .product-lightbox")).toBeNull();
  });
});

describe("assetUrl: encoding de rutas con + y espacios", () => {
  it("codifica + y espacios por segmento sin tocar los separadores", () => {
    expect(assetUrl("products/palas/RAPTOR+/RAPTOR1.3.webp")).toContain(
      "products/palas/RAPTOR%2B/RAPTOR1.3.webp",
    );
    expect(assetUrl("products/palas/RAPTOR 2027/front.webp")).toContain(
      "products/palas/RAPTOR%202027/front.webp",
    );
    expect(assetUrl("products/bolsos/TOUR BAG/Negro/frontal.jpeg")).toContain(
      "products/bolsos/TOUR%20BAG/Negro/frontal.jpeg",
    );
  });

  it("deja intactas las rutas simples", () => {
    expect(assetUrl("products/palas/raptor/front.webp")).toContain("products/palas/raptor/front.webp");
  });

  it("el modal renderiza la imagen principal codificada", () => {
    render(<ProductModal {...props} />);
    const main = screen.getByAltText(/Raptor\+, imagen 1 de/);
    expect(main.getAttribute("src")).toContain("products/palas/RAPTOR%2B/RAPTOR1.3.webp");
  });
});
