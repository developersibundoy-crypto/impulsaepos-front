import React, { useState } from 'react';
import API from '../api/api';

interface WompiProps {
  /** Código oficial del plan SaaS (ej. '30', '180_FE', '30_TIENDA', '365_TIENDA_FE', 'TIENDA_30'). */
  planCode?: string;
  /** ID de la empresa que realiza el pago (si no hay JWT autenticado, p. ej. renovación vencida). */
  empresaId?: number | null;
  /** Retrocompatibilidad opcional si un componente aún envía la referencia legacy. */
  reference?: string;
  /** Informativo para el botón si se desea mostrar el monto. */
  amountInCents?: number;
  buttonLabel?: string;
  onPaymentResult?: (transaction: any) => void;
}

function cargarScriptWompi(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).WidgetCheckout) {
      resolve();
      return;
    }

    const existente = document.querySelector<HTMLScriptElement>('script[src="https://checkout.wompi.co/widget.js"]');
    if (existente) {
      if ((window as any).WidgetCheckout) {
        resolve();
        return;
      }
      existente.addEventListener('load', () => resolve(), { once: true });
      existente.addEventListener('error', () => reject(new Error('No se pudo cargar el widget de Wompi.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.wompi.co/widget.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('No se pudo cargar el widget de Wompi. Verifica tu conexión.'));
    document.body.appendChild(script);
  });
}

const WompiCheckout: React.FC<WompiProps> = ({
  planCode,
  empresaId,
  reference,
  amountInCents,
  buttonLabel = 'Pagar con Wompi',
  onPaymentResult,
}) => {
  const [cargando, setCargando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [estadoPago, setEstadoPago] = useState<string | null>(null);

  const resolverEmpresaId = (): number | null => {
    if (typeof empresaId === 'number' && Number.isInteger(empresaId) && empresaId > 0) {
      return empresaId;
    }
    const stored = Number(localStorage.getItem('adminEmpresaId'));
    if (Number.isInteger(stored) && stored > 0) {
      return stored;
    }
    return null;
  };

  const handlePagar = async () => {
    setErrorMsg(null);
    setEstadoPago(null);

    const empId = resolverEmpresaId();
    const tieneSesion = Boolean(localStorage.getItem('adminToken') || localStorage.getItem('token'));
    if (!empId && !tieneSesion) {
      setErrorMsg('No se pudo identificar tu empresa. Inicia sesión o vuelve desde el enlace de renovación de tu empresa.');
      return;
    }

    setCargando(true);
    try {
      const { data } = await API.post('/suscripciones/checkout-wompi', {
        planCode,
        empresa_id: empId,
        reference,
      });

      await cargarScriptWompi();

      if (!(window as any).WidgetCheckout) {
        throw new Error('El widget de Wompi no se inicializó correctamente.');
      }

      const checkout = new (window as any).WidgetCheckout({
        currency: data.currency || 'COP',
        amountInCents: data.amountInCents,
        reference: data.reference,
        publicKey: data.publicKey,
        signature: {
          integrity: data.signatureIntegrity,
        },
      });

      checkout.open((result: any) => {
        const transaction = result?.transaction;
        if (onPaymentResult) {
          onPaymentResult(transaction);
        }
        if (transaction?.status === 'APPROVED') {
          setEstadoPago(
            `Pago aprobado para ${data.empresaNombre} (Ref: ${data.reference}). Tu plan se activará en segundos.`
          );
        } else if (transaction?.status === 'PENDING') {
          setEstadoPago(
            `Pago en proceso para ${data.empresaNombre}. Cuando Wompi confirme la transacción se activará tu plan.`
          );
        } else if (transaction?.status === 'DECLINED' || transaction?.status === 'ERROR') {
          setErrorMsg(`El pago no fue aprobado (${transaction.status}). Puedes intentarlo nuevamente.`);
        }
      });
    } catch (err: any) {
      const mensajeBackend = err?.response?.data?.error;
      setErrorMsg(mensajeBackend || err?.message || 'Error al iniciar el pago con Wompi.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center gap-2 my-3 w-full">
      <button
        type="button"
        onClick={handlePagar}
        disabled={cargando}
        className="w-full px-5 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-black text-xs uppercase tracking-widest shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2"
      >
        {cargando ? (
          <>
            <span className="inline-block w-4 h-4 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
            <span>Preparando Wompi...</span>
          </>
        ) : (
          <>
            <span>💳</span>
            <span>{buttonLabel}</span>
            {typeof amountInCents === 'number' && amountInCents > 0 && (
              <span className="opacity-80 font-bold">
                · ${(amountInCents / 100).toLocaleString('es-CO')}
              </span>
            )}
          </>
        )}
      </button>

      {estadoPago && (
        <div className="w-full p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold text-center leading-snug">
          ✅ {estadoPago}
        </div>
      )}

      {errorMsg && (
        <div className="w-full p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-semibold text-center leading-snug">
          ⚠️ {errorMsg}
        </div>
      )}
    </div>
  );
};

export default WompiCheckout;
