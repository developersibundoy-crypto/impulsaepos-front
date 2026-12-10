import React, { useState, useEffect, useRef } from "react";
import API from "../api/api";
import { formatCOP } from "../utils/format";

interface QuickSaleProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSearch?: string;
  onProductCreated: (producto: any, qty: number) => void;
  onSelectExistingProduct?: (producto: any) => void;
}

const generarReferenciaSugerida = () => {
  const sufijo = `${Date.now().toString().slice(-5)}${Math.floor(10 + Math.random() * 89)}`;
  return `VR-${sufijo}`;
};

export function QuickSaleProductModal({
  isOpen,
  onClose,
  initialSearch = "",
  onProductCreated,
  onSelectExistingProduct,
}: QuickSaleProductModalProps) {
  const [referencia, setReferencia] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [precioVenta, setPrecioVenta] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [categoria, setCategoria] = useState("");
  const [categoriasDisponibles, setCategoriasDisponibles] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingMatch, setExistingMatch] = useState<any | null>(null);

  const descInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setExistingMatch(null);
    setPrecioVenta("");
    setCantidad("1");
    setCategoria("");

    const trimmed = (initialSearch || "").trim();
    const pareceCodigo = trimmed.length > 0 && !trimmed.includes(" ") && /[0-9]/.test(trimmed);
    if (pareceCodigo) {
      setReferencia(trimmed);
      setDescripcion("");
    } else if (trimmed.length > 0) {
      setReferencia("");
      setDescripcion(trimmed);
    } else {
      setReferencia("");
      setDescripcion("");
    }

    API.get("/productos/categorias")
      .then((res) => {
        if (Array.isArray(res.data)) setCategoriasDisponibles(res.data);
      })
      .catch(() => {});

    setTimeout(() => {
      descInputRef.current?.focus();
    }, 80);
  }, [isOpen, initialSearch]);

  if (!isOpen) return null;

  const parsearCOP = (val: string): number => {
    const digits = val.replace(/\D/g, "");
    return digits ? parseInt(digits, 10) : 0;
  };

  const handlePrecioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    if (!digits) {
      setPrecioVenta("");
    } else {
      setPrecioVenta(new Intl.NumberFormat("de-DE").format(parseInt(digits, 10)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExistingMatch(null);

    const descLimpia = descripcion.trim();
    const precioNum = parsearCOP(precioVenta);
    const cantNum = parseInt(cantidad, 10);

    if (!descLimpia) {
      setError("Ingresa la descripción o nombre del producto.");
      return;
    }
    if (!precioNum || precioNum <= 0) {
      setError("Ingresa un precio de venta válido mayor a $0.");
      return;
    }
    if (!Number.isFinite(cantNum) || cantNum < 1) {
      setError("La cantidad a vender debe ser al menos 1.");
      return;
    }

    setGuardando(true);
    try {
      const res = await API.post("/productos/venta-rapida", {
        referencia: referencia.trim(), // Si viene vacía el backend la autogenera (VR-XXXXX)
        nombre: descLimpia,
        precio_venta: precioNum,
        cantidad: cantNum,
        categoria: categoria.trim(),
      });

      const productoCreado = res.data?.producto;
      if (!productoCreado) {
        throw new Error("El servidor no devolvió el producto creado.");
      }

      onProductCreated(productoCreado, cantNum);
      onClose();
    } catch (err: any) {
      const resp = err?.response?.data;
      if (err?.response?.status === 409 && resp?.existingProduct) {
        setExistingMatch(resp.existingProduct);
      }
      setError(resp?.error || err?.message || "No se pudo registrar el producto rápido.");
    } finally {
      setGuardando(false);
    }
  };

  const precioPreview = parsearCOP(precioVenta);
  const cantPreview = Math.max(1, parseInt(cantidad, 10) || 1);

  return (
    <div className="fixed inset-0 z-[450] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-md"
        onClick={() => !guardando && onClose()}
      />

      <div className="relative w-full max-w-lg bg-white rounded-[36px] shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-orange-50 via-amber-50/60 to-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-orange-500 text-white flex items-center justify-center text-xl shadow-lg shadow-orange-200">
              ⚡
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight uppercase">
                Registro y Venta Rápida
              </h2>
              <p className="text-[11px] text-slate-500 font-medium">
                Guarda el producto en BD y agrégalo de inmediato al carrito
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={guardando}
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-rose-500 hover:border-rose-200 flex items-center justify-center transition-all"
          >
            ✕
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Referencia */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                Referencia / Código
              </label>
              <button
                type="button"
                onClick={() => setReferencia(generarReferenciaSugerida())}
                className="text-[10px] font-bold text-orange-600 hover:text-orange-700 uppercase tracking-wider px-2 py-0.5 bg-orange-50 rounded-lg border border-orange-100 transition-colors"
              >
                ✨ Autogenerar
              </button>
            </div>
            <input
              type="text"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              placeholder="Ej: REF-001 (si lo dejas vacío se autogenera VR-...)"
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 uppercase outline-none focus:bg-white focus:border-orange-400 focus:ring-4 focus:ring-orange-50 transition-all"
            />
          </div>

          {/* Descripción / Nombre */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
              Descripción del Producto <span className="text-rose-500">*</span>
            </label>
            <input
              ref={descInputRef}
              type="text"
              required
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Ej: ZAPATOS CASUALES NEGROS T38"
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-900 uppercase outline-none focus:bg-white focus:border-orange-400 focus:ring-4 focus:ring-orange-50 transition-all"
            />
          </div>

          {/* Precio de Venta + Cantidad */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                Costo / Precio de Venta ($) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={precioVenta}
                  onChange={handlePrecioChange}
                  placeholder="0"
                  className="w-full pl-9 pr-4 py-3.5 bg-orange-50/40 border border-orange-200 rounded-2xl text-base font-bold text-slate-900 outline-none focus:bg-white focus:border-orange-500 focus:ring-4 focus:ring-orange-50 transition-all"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                Cantidad
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-base font-bold text-center text-slate-900 outline-none focus:bg-white focus:border-orange-400 focus:ring-4 focus:ring-orange-50 transition-all"
              />
            </div>
          </div>

          {/* Categoría (Opcional) */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
              Categoría <span className="text-slate-400 font-normal normal-case">(Opcional — por defecto "Venta Rápida")</span>
            </label>
            <input
              type="text"
              list="quick-sale-categorias-list"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder="Selecciona o escribe una categoría..."
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-700 outline-none focus:bg-white focus:border-orange-400 focus:ring-4 focus:ring-orange-50 transition-all"
            />
            <datalist id="quick-sale-categorias-list">
              <option value="Venta Rápida" />
              {categoriasDisponibles.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>

          {/* Resumen de impacto en Kardex y Total */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs">
            <div className="space-y-0.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                Cuadre Automático de Kardex
              </span>
              <span className="text-slate-600">
                Ingresa <strong>+{cantPreview}</strong> und → al cobrar sale <strong>-{cantPreview}</strong> und (queda en 0)
              </span>
            </div>
            {precioPreview > 0 && (
              <div className="text-right shrink-0 ml-3">
                <span className="text-[9px] font-bold text-slate-400 uppercase block">Subtotal</span>
                <span className="text-base font-bold text-orange-600">
                  {formatCOP(precioPreview * cantPreview)}
                </span>
              </div>
            )}
          </div>

          {/* Error / Producto ya existente */}
          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-2">
              <p className="text-xs font-semibold text-rose-700 flex items-center gap-2">
                <span>⚠️</span> {error}
              </p>
              {existingMatch && onSelectExistingProduct && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectExistingProduct(existingMatch);
                    onClose();
                  }}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all"
                >
                  🛒 Usar producto existente ({existingMatch.nombre}) y agregar al carrito
                </button>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              disabled={guardando}
              onClick={onClose}
              className="px-5 py-3.5 bg-slate-100 text-slate-600 rounded-2xl text-xs font-bold uppercase tracking-widest hover:bg-slate-200 transition-all"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="flex-1 py-3.5 px-6 bg-orange-500 hover:bg-orange-600 text-white rounded-2xl text-xs font-bold uppercase tracking-widest shadow-lg shadow-orange-200 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {guardando ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <span>⚡</span> Guardar y Agregar al Carrito
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

