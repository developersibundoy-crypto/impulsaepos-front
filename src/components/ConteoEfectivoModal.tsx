import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { formatCOP } from '../utils/format';

export interface DenominacionCOP {
  key: string;
  label: string;
  valor: number;
  tipo: 'billete' | 'moneda';
}

export const DENOMINACIONES_BILLETES: DenominacionCOP[] = [
  { key: 'billete_100000', label: '$100.000', valor: 100000, tipo: 'billete' },
  { key: 'billete_50000', label: '$50.000', valor: 50000, tipo: 'billete' },
  { key: 'billete_20000', label: '$20.000', valor: 20000, tipo: 'billete' },
  { key: 'billete_10000', label: '$10.000', valor: 10000, tipo: 'billete' },
  { key: 'billete_5000', label: '$5.000', valor: 5000, tipo: 'billete' },
  { key: 'billete_2000', label: '$2.000', valor: 2000, tipo: 'billete' },
  { key: 'billete_1000', label: '$1.000', valor: 1000, tipo: 'billete' },
];

export const DENOMINACIONES_MONEDAS: DenominacionCOP[] = [
  { key: 'moneda_1000', label: '$1.000', valor: 1000, tipo: 'moneda' },
  { key: 'moneda_500', label: '$500', valor: 500, tipo: 'moneda' },
  { key: 'moneda_200', label: '$200', valor: 200, tipo: 'moneda' },
  { key: 'moneda_100', label: '$100', valor: 100, tipo: 'moneda' },
  { key: 'moneda_50', label: '$50', valor: 50, tipo: 'moneda' },
];

export type CantidadesConteo = Record<string, number>;

interface ConteoEfectivoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAplicar: (total: number, cantidades: CantidadesConteo) => void;
  valorEsperado?: number;
  cantidadesIniciales?: CantidadesConteo;
}

const MAX_UNIDADES_POR_DENOMINACION = 99999;

const ConteoEfectivoModal: React.FC<ConteoEfectivoModalProps> = ({
  isOpen,
  onClose,
  onAplicar,
  valorEsperado = 0,
  cantidadesIniciales,
}) => {
  const [cantidades, setCantidades] = useState<CantidadesConteo>({});

  useEffect(() => {
    if (isOpen) {
      setCantidades(cantidadesIniciales ? { ...cantidadesIniciales } : {});
    }
  }, [isOpen, cantidadesIniciales]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const subtotalBilletes = useMemo(
    () =>
      DENOMINACIONES_BILLETES.reduce(
        (acc, d) => acc + (cantidades[d.key] || 0) * d.valor,
        0
      ),
    [cantidades]
  );

  const subtotalMonedas = useMemo(
    () =>
      DENOMINACIONES_MONEDAS.reduce(
        (acc, d) => acc + (cantidades[d.key] || 0) * d.valor,
        0
      ),
    [cantidades]
  );

  const totalContado = subtotalBilletes + subtotalMonedas;
  const diferencia = totalContado - (Number(valorEsperado) || 0);

  const actualizarCantidad = (key: string, raw: string) => {
    const soloDigitos = raw.replace(/\D/g, '');
    const num = soloDigitos === '' ? 0 : Math.min(parseInt(soloDigitos, 10), MAX_UNIDADES_POR_DENOMINACION);
    setCantidades((prev) => ({ ...prev, [key]: num }));
  };

  const ajustarCantidad = (key: string, delta: number) => {
    setCantidades((prev) => {
      const actual = prev[key] || 0;
      const siguiente = Math.max(0, Math.min(actual + delta, MAX_UNIDADES_POR_DENOMINACION));
      return { ...prev, [key]: siguiente };
    });
  };

  const handleLimpiar = () => {
    setCantidades({});
  };

  const handleEnviar = () => {
    onAplicar(totalContado, cantidades);
  };

  if (!isOpen) return null;

  const renderFila = (d: DenominacionCOP) => {
    const qty = cantidades[d.key] || 0;
    const subtotal = qty * d.valor;
    const esBillete = d.tipo === 'billete';

    return (
      <div
        key={d.key}
        className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border transition-all ${
          qty > 0
            ? esBillete
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-amber-50/70 border-amber-200'
            : 'bg-slate-50/70 border-slate-200/80 hover:bg-white'
        }`}
      >
        <div className="min-w-[82px]">
          <span
            className={`inline-block px-2.5 py-1 rounded-xl text-xs font-black tracking-tight ${
              esBillete
                ? 'bg-emerald-600/10 text-emerald-800 border border-emerald-200/80'
                : 'bg-amber-500/15 text-amber-800 border border-amber-200/80'
            }`}
          >
            {d.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => ajustarCantidad(d.key, -1)}
            disabled={qty <= 0}
            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-35 font-black text-sm flex items-center justify-center transition-colors"
            aria-label={`Restar ${d.tipo} de ${d.label}`}
          >
            −
          </button>
          <input
            type="text"
            inputMode="numeric"
            value={qty === 0 ? '' : String(qty)}
            placeholder="0"
            onChange={(e) => actualizarCantidad(d.key, e.target.value)}
            className="w-16 py-1.5 px-2 bg-white border border-slate-200 rounded-xl text-center text-sm font-black text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
            aria-label={`Cantidad de ${d.tipo} de ${d.label}`}
          />
          <button
            type="button"
            onClick={() => ajustarCantidad(d.key, 1)}
            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 font-black text-sm flex items-center justify-center transition-colors"
            aria-label={`Sumar ${d.tipo} de ${d.label}`}
          >
            +
          </button>
        </div>

        <div className="min-w-[90px] text-right">
          <span
            className={`text-xs font-black tracking-tight ${
              subtotal > 0 ? 'text-slate-900' : 'text-slate-300'
            }`}
          >
            {formatCOP(subtotal)}
          </span>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10050] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] bg-white rounded-[32px] shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Encabezado */}
        <div className="px-6 py-5 bg-[#1a1c2e] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-2xl">
              🧮
            </div>
            <div>
              <h3 className="text-lg font-black uppercase tracking-tight italic leading-tight">
                Conteo de Billetes y Monedas
              </h3>
              <p className="text-[10px] text-indigo-200/70 uppercase tracking-[0.2em] font-bold">
                Denominaciones Oficiales de Colombia (COP)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-rose-500/80 text-white/80 hover:text-white flex items-center justify-center transition-colors text-lg"
            title="Cerrar"
          >
            ✕
          </button>
        </div>

        {/* Cuerpo: Billetes y Monedas */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Columna Billetes */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-[11px] font-black uppercase tracking-widest text-emerald-700 flex items-center gap-1.5">
                  <span>💵</span> Billetes
                </span>
                <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  {formatCOP(subtotalBilletes)}
                </span>
              </div>
              <div className="space-y-2">
                {DENOMINACIONES_BILLETES.map(renderFila)}
              </div>
            </div>

            {/* Columna Monedas */}
            <div className="space-y-2.5 flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1 mb-1">
                  <span className="text-[11px] font-black uppercase tracking-widest text-amber-700 flex items-center gap-1.5">
                    <span>🪙</span> Monedas
                  </span>
                  <span className="text-xs font-black text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                    {formatCOP(subtotalMonedas)}
                  </span>
                </div>
                <div className="space-y-2">
                  {DENOMINACIONES_MONEDAS.map(renderFila)}
                </div>
              </div>

              {/* Resumen comparativo en vivo */}
              <div className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-slate-500">Valor Esperado en Caja</span>
                  <span className="font-black text-blue-700">{formatCOP(valorEsperado)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-200/80">
                  <span className="font-bold uppercase tracking-wider text-slate-500">Diferencia Estimada</span>
                  <span
                    className={`font-black px-2 py-0.5 rounded-lg ${
                      diferencia === 0
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {formatCOP(diferencia)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pie: Total y Acciones */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
              Total Efectivo Contado
            </p>
            <p className="text-3xl font-black text-indigo-700 tracking-tighter italic leading-none mt-0.5">
              {formatCOP(totalContado)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            <button
              type="button"
              onClick={handleLimpiar}
              className="px-4 py-3 rounded-2xl bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 font-black text-[10px] uppercase tracking-widest transition-all"
            >
              🧹 Limpiar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3 rounded-2xl bg-slate-200/70 text-slate-600 hover:bg-slate-200 font-black text-[10px] uppercase tracking-widest transition-all"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleEnviar}
              className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] uppercase tracking-widest shadow-lg shadow-emerald-600/20 transition-all active:scale-95 flex items-center gap-2"
            >
              <span>✅</span> Enviar a Conteo Físico
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ConteoEfectivoModal;

