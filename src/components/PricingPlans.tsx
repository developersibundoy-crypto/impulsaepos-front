import React, { useState, useEffect } from 'react';
import WompiCheckout from './WompiCheckout';
import API from '../api/api';

type PlanCategory = 'standard' | 'facturacion' | 'tienda';
type PlanPeriod = 'mensual' | 'semestral' | 'anual';

interface PlanOption {
  id: string;
  label: string;
  precio: number;
  amount: number;
  desc: string;
  tag: string;
  ahorro?: string;
}

const PLANES_STANDARD: Record<PlanPeriod, PlanOption> = {
  mensual: { id: '30', label: 'Mensual', precio: 70000, amount: 7000000, desc: '30 Días de Acceso POS', tag: 'Básico' },
  semestral: { id: '180', label: 'Semestral', precio: 378000, amount: 37800000, desc: '180 Días de Acceso POS', tag: 'Popular', ahorro: '10%' },
  anual: { id: '365', label: 'Anual', precio: 672000, amount: 67200000, desc: '365 Días de Acceso POS', tag: 'Mejor Valor', ahorro: '20%' }
};

const PLANES_FACTURACION: Record<PlanPeriod, PlanOption> = {
  mensual: { id: '30_FE', label: 'Mensual + FE', precio: 100000, amount: 10000000, desc: '30 Días POS + Facturación Electrónica', tag: 'Pro' },
  semestral: { id: '180_FE', label: 'Semestral + FE', precio: 540000, amount: 54000000, desc: '180 Días POS + Facturación Electrónica', tag: 'Pro', ahorro: '10%' },
  anual: { id: '365_FE', label: 'Anual + FE', precio: 960000, amount: 96000000, desc: '365 Días POS + Facturación Electrónica', tag: 'Empresarial', ahorro: '20%' }
};

const PLANES_TIENDA: Record<PlanPeriod, PlanOption> = {
  mensual: { id: '30_TIENDA', label: 'Mensual + Tienda', precio: 140000, amount: 14000000, desc: '30 Días POS + Tienda en Línea', tag: 'E-Commerce' },
  semestral: { id: '180_TIENDA', label: 'Semestral + Tienda', precio: 756000, amount: 75600000, desc: '180 Días POS + Tienda en Línea', tag: 'E-Commerce', ahorro: '10%' },
  anual: { id: '365_TIENDA', label: 'Anual + Tienda', precio: 1344000, amount: 134400000, desc: '365 Días POS + Tienda en Línea', tag: 'Mejor Valor', ahorro: '20%' }
};

const PLANES_TIENDA_FE: Record<PlanPeriod, PlanOption> = {
  mensual: { id: '30_TIENDA_FE', label: 'Mensual Full', precio: 160000, amount: 16000000, desc: '30 Días POS + Tienda en Línea + FE', tag: 'Todo Incluido' },
  semestral: { id: '180_TIENDA_FE', label: 'Semestral Full', precio: 864000, amount: 86400000, desc: '180 Días POS + Tienda en Línea + FE', tag: 'Todo Incluido', ahorro: '10%' },
  anual: { id: '365_TIENDA_FE', label: 'Anual Full', precio: 1536000, amount: 153600000, desc: '365 Días POS + Tienda en Línea + FE', tag: 'Empresarial Full', ahorro: '20%' }
};

interface PricingPlansProps {
  isFullPage?: boolean;
  empresaId?: number | null;
}

const PricingPlans: React.FC<PricingPlansProps> = ({ isFullPage, empresaId }) => {
  const [planCategory, setPlanCategory] = useState<PlanCategory>('standard');
  const [incluirFEEnTienda, setIncluirFEEnTienda] = useState<boolean>(false);
  const [selectedPlan, setSelectedPlan] = useState<PlanPeriod>('mensual');
  const [checkoutInfo, setCheckoutInfo] = useState<{
    wompiConfigurado: boolean;
    empresaId: number | null;
    empresaNombre: string | null;
  } | null>(null);

  const resolvedEmpresaId = (() => {
    if (typeof empresaId === 'number' && Number.isInteger(empresaId) && empresaId > 0) {
      return empresaId;
    }
    const stored = Number(localStorage.getItem('adminEmpresaId'));
    return Number.isInteger(stored) && stored > 0 ? stored : null;
  })();

  useEffect(() => {
    let activo = true;
    const params = resolvedEmpresaId ? { empresa_id: resolvedEmpresaId } : undefined;
    API.get('/suscripciones/checkout-info', { params })
      .then((res) => {
        if (activo) setCheckoutInfo(res.data);
      })
      .catch(() => {
        if (activo) setCheckoutInfo(null);
      });
    return () => {
      activo = false;
    };
  }, [resolvedEmpresaId]);

  const currentPlanes =
    planCategory === 'standard'
      ? PLANES_STANDARD
      : planCategory === 'facturacion'
        ? PLANES_FACTURACION
        : incluirFEEnTienda
          ? PLANES_TIENDA_FE
          : PLANES_TIENDA;

  const activePlan = currentPlanes[selectedPlan];
  const checkoutKey = `${planCategory}_${planCategory === 'tienda' && incluirFEEnTienda ? 'fe' : 'base'}_${selectedPlan}_${resolvedEmpresaId ?? 'none'}`;

  const beneficiosActivos =
    planCategory === 'standard'
      ? ['Sistema POS completo e inventario', 'Reportes, Caja, Separados y Kardex']
      : planCategory === 'facturacion'
        ? ['Sistema POS completo e inventario', 'Facturación Electrónica DIAN ilimitada']
        : incluirFEEnTienda
          ? ['Sistema POS completo e inventario', 'Tienda en Línea sincronizada 24/7', 'Facturación Electrónica DIAN incluida']
          : ['Sistema POS completo e inventario', 'Tienda en Línea sincronizada 24/7'];

  return (
    <div className={`bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 ${isFullPage ? 'rounded-[3rem]' : 'rounded-[2rem]'} p-6 lg:p-10 text-white shadow-2xl flex flex-col xl:flex-row items-center gap-10 border-4 border-indigo-500/10 overflow-hidden relative`}>
      
      <div className="flex-1 space-y-6 text-center xl:text-left w-full relative z-10">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-indigo-500/20 rounded-full text-[9px] font-black uppercase tracking-widest border border-indigo-400/20 backdrop-blur-md">
          <span className="flex h-2 w-2 rounded-full bg-indigo-400 animate-pulse"></span>
          Selecciona tu Plan de Crecimiento
        </div>
        
        <h2 className="text-3xl lg:text-4xl font-black tracking-tighter leading-none italic uppercase">
          Activa tu <span className="text-indigo-400">Potencial</span>
        </h2>

        {/* Selector de Categoría */}
        <div className="flex flex-wrap gap-2 justify-center xl:justify-start">
          <button
            type="button"
            onClick={() => { setPlanCategory('standard'); setSelectedPlan('mensual'); }}
            className={`px-4 py-3 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all ${planCategory === 'standard' ? 'bg-indigo-600 text-white shadow-lg' : 'bg-white/5 text-slate-400 border border-white/10 hover:bg-white/10'}`}
          >
            📊 Planes Estándar
          </button>
          <button
            type="button"
            onClick={() => { setPlanCategory('facturacion'); setSelectedPlan('mensual'); }}
            className={`px-4 py-3 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all ${planCategory === 'facturacion' ? 'bg-amber-500 text-white shadow-lg' : 'bg-white/5 text-slate-400 border border-white/10 hover:bg-white/10'}`}
          >
            ⚡ Facturación Electrónica
          </button>
          <button
            type="button"
            onClick={() => { setPlanCategory('tienda'); setIncluirFEEnTienda(false); setSelectedPlan('mensual'); }}
            className={`px-4 py-3 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all ${planCategory === 'tienda' ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20' : 'bg-white/5 text-slate-300 border border-emerald-400/20 hover:bg-emerald-500/10'}`}
          >
            🌐 Tienda en Línea
          </button>
        </div>

        {/* Sub-opciones dentro de Tienda en Línea: Solo Tienda ($140.000) vs Tienda + Facturación Electrónica ($160.000) */}
        {planCategory === 'tienda' && (
          <div className="p-3 bg-white/5 border border-emerald-400/20 rounded-2xl space-y-2 animate-in fade-in duration-300">
            <p className="text-[9px] font-black uppercase tracking-widest text-emerald-300 text-center xl:text-left px-1">
              Elige la modalidad de tu plan Tienda en Línea:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIncluirFEEnTienda(false)}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                  !incluirFEEnTienda
                    ? 'bg-emerald-500/20 border-emerald-400 text-white shadow-md'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider block">🌐 Tienda en Línea</span>
                  <span className="text-[9px] text-slate-300/80 block">POS + Catálogo & Ventas Online</span>
                </div>
                <span className="text-sm font-black text-emerald-300 shrink-0">$140.000<span className="text-[8px] font-normal opacity-70">/mes</span></span>
              </button>

              <button
                type="button"
                onClick={() => setIncluirFEEnTienda(true)}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 relative overflow-hidden ${
                  incluirFEEnTienda
                    ? 'bg-amber-500/20 border-amber-400 text-white shadow-md'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider block">🚀 Tienda + Facturación Elec.</span>
                  <span className="text-[9px] text-slate-300/80 block">POS + Tienda Online + DIAN</span>
                </div>
                <span className="text-sm font-black text-amber-300 shrink-0">$160.000<span className="text-[8px] font-normal opacity-70">/mes</span></span>
              </button>
            </div>
          </div>
        )}

        {/* Grid de Opciones (Periodos) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(Object.keys(currentPlanes) as PlanPeriod[]).map((key) => (
            <button
              type="button"
              key={key}
              onClick={() => setSelectedPlan(key)}
              className={`p-5 rounded-2xl border-2 transition-all duration-300 flex flex-col items-center gap-1 relative overflow-hidden ${
                selectedPlan === key 
                ? 'border-indigo-400 bg-indigo-500/10 shadow-lg shadow-indigo-500/20 translate-y-[-4px]' 
                : 'border-white/5 bg-white/5 hover:bg-white/10'
              }`}
            >
              {currentPlanes[key].ahorro && (
                <span className="absolute top-1 right-1 bg-emerald-500 text-[7px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter">-{currentPlanes[key].ahorro}</span>
              )}
              <span className={`text-[8px] font-black uppercase tracking-widest ${selectedPlan === key ? 'text-indigo-300' : 'text-slate-400'}`}>{currentPlanes[key].label}</span>
              <span className="text-xl font-black tracking-tighter">${currentPlanes[key].precio.toLocaleString('es-CO')}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Checkout Card */}
      <div className="w-full xl:w-[340px] shrink-0 bg-white/5 backdrop-blur-2xl p-8 rounded-[2.5rem] border border-white/10 flex flex-col items-center justify-center text-center shadow-2xl relative">
        <div className="w-14 h-14 bg-indigo-600 rounded-2xl flex items-center justify-center text-2xl mb-4 shadow-xl shadow-indigo-900/40">
          {planCategory === 'tienda' ? (incluirFEEnTienda ? '🚀' : '🌐') : planCategory === 'facturacion' ? '⚡' : '💎'}
        </div>
        <span className="px-3 py-1 mb-2 rounded-full bg-white/10 text-[9px] font-black uppercase tracking-widest text-indigo-200">
          {activePlan.desc}
        </span>
        <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Total a Pagar</p>
        <h4 className="text-4xl font-black text-white mb-4 tracking-tighter">
          ${activePlan.precio.toLocaleString('es-CO')}
          <span className="text-[10px] opacity-40 font-bold lowercase tracking-normal pl-1">
            {selectedPlan === 'mensual' ? '/mes' : selectedPlan === 'semestral' ? '/sem' : '/año'}
          </span>
        </h4>

        <div className="w-full space-y-1.5 mb-5 text-left bg-white/5 rounded-2xl p-3 border border-white/5">
          {beneficiosActivos.map((b, i) => (
            <div key={i} className="flex items-center gap-2 text-[10px] text-slate-200">
              <span className="text-emerald-400 font-black">✓</span>
              <span>{b}</span>
            </div>
          ))}
        </div>
        
        {checkoutInfo?.empresaNombre && checkoutInfo?.empresaId && (
          <div className="w-full mb-4 px-3 py-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-[10px] text-indigo-100 font-bold text-center">
            🏢 Licencia para: <span className="text-white">{checkoutInfo.empresaNombre}</span>{' '}
            <span className="opacity-70">(ID #{checkoutInfo.empresaId})</span>
          </div>
        )}

        {checkoutInfo && !checkoutInfo.wompiConfigurado && (
          <div className="w-full mb-3 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[10px] text-amber-200 font-semibold text-center leading-snug">
            ⚠️ Pasarela Wompi pendiente de llaves reales en Configuración Maestra Wompi.
          </div>
        )}

        <div className="w-full transition-transform duration-300">
          <WompiCheckout
            key={checkoutKey}
            planCode={activePlan.id}
            empresaId={checkoutInfo?.empresaId ?? resolvedEmpresaId}
            amountInCents={activePlan.amount}
          />
        </div>
        
        <p className="text-[8px] text-indigo-300/40 font-black mt-4 uppercase tracking-[0.2em]">
          Activación Inmediata
        </p>
      </div>

      {/* Decorativos */}
      <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/4 w-64 h-64 bg-indigo-500/10 rounded-full blur-[80px] pointer-events-none"></div>
    </div>
  );
};

export default PricingPlans;
