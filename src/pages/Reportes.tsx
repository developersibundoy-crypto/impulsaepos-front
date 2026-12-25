import React, { useState, useEffect, useRef, useMemo } from "react";
import API from "../api/api";
import { formatCOP } from "../utils/format";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, Cell } from 'recharts';
import * as XLSX from 'xlsx';
import { useReactToPrint } from "react-to-print";
import PrintReceipt from "../components/PrintReceipt";

// ─── Utilidades puras para Consolidación de Reportes y Cuadre de Caja ────────
const redondear2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const obtenerFechaLocalYMD = (fechaVal: any): string => {
  if (!fechaVal) return "";
  const str = String(fechaVal).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str) && !str.includes("T") && !str.endsWith("Z")) {
    return str.slice(0, 10);
  }
  try {
    const d = new Date(str);
    if (isNaN(d.getTime())) return str.slice(0, 10);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return str.slice(0, 10);
  }
};

const esFacturaSeparadoCompletado = (f: any): boolean => {
  if (!f) return false;
  if (Boolean(f.origen_separado)) return true;
  return String(f.metodo_pago || "").trim().toLowerCase() === "separado";
};

const esMovimientoManualCaja = (m: any): boolean => {
  if (!m) return false;
  const monto = Number(m.monto) || 0;
  if (monto <= 0) return false;
  const desc = String(m.descripcion || "").trim();
  if (/^(ABONO_SEPARADO|DEVOLUCION_SEPARADO)\s*:/i.test(desc)) return false;
  return true;
};

interface MetodoPagoResumen {
  ventas: number;
  abonos: number;
  total: number;
}

const calcularConsolidadoGeneral = ({
  facturas,
  abonos,
  cambiosFactura,
  sesionesCaja,
  movimientosCaja,
  cajeroNombreFiltro,
  startDate,
  endDate,
}: {
  facturas: any[];
  abonos: any[];
  cambiosFactura?: any[];
  sesionesCaja: any[];
  movimientosCaja: any[];
  cajeroNombreFiltro: string;
  startDate: string;
  endDate: string;
}) => {
  const filtroNorm = (cajeroNombreFiltro || "").trim().toLowerCase();
  const facturasFiltradas = filtroNorm
    ? (facturas || []).filter((f: any) => String(f?.cajero || "").trim().toLowerCase() === filtroNorm)
    : (facturas || []);

  const facturasDirectas: any[] = [];
  const facturasSeparadoExcluidas: any[] = [];

  for (const f of facturasFiltradas) {
    if (esFacturaSeparadoCompletado(f)) {
      facturasSeparadoExcluidas.push(f);
    } else {
      facturasDirectas.push(f);
    }
  }

  const metodos: Record<"efectivo" | "transferencia" | "tarjeta" | "addi" | "sistecredito" | "credito", MetodoPagoResumen> = {
    efectivo: { ventas: 0, abonos: 0, total: 0 },
    transferencia: { ventas: 0, abonos: 0, total: 0 },
    tarjeta: { ventas: 0, abonos: 0, total: 0 },
    addi: { ventas: 0, abonos: 0, total: 0 },
    sistecredito: { ventas: 0, abonos: 0, total: 0 },
    credito: { ventas: 0, abonos: 0, total: 0 },
  };

  const mixtoDetalle = {
    count: 0,
    total: 0,
    efectivo: 0,
    transferencia: 0,
  };

  let ventasDirectasBrutas = 0;
  let ivaVentasDirectas = 0;

  for (const f of facturasDirectas) {
    const total = Number(f.total) || 0;
    const iva = Number(f.iva) || 0;
    const pef = Number(f.pago_efectivo) || 0;
    const ptr = Number(f.pago_transferencia) || 0;
    const metodo = String(f.metodo_pago || "Efectivo").trim().toLowerCase();

    ventasDirectasBrutas += total;
    ivaVentasDirectas += iva;

    if (metodo === "efectivo") {
      if (pef > 0 && ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.transferencia.ventas += ptr;
      } else {
        metodos.efectivo.ventas += pef > 0 ? pef : total;
      }
    } else if (metodo === "transferencia") {
      if (pef > 0 && ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.transferencia.ventas += ptr;
      } else {
        metodos.transferencia.ventas += ptr > 0 ? ptr : total;
      }
    } else if (metodo === "tarjeta") {
      if (pef > 0 && ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.tarjeta.ventas += ptr;
      } else {
        metodos.tarjeta.ventas += ptr > 0 ? ptr : total;
      }
    } else if (metodo === "addi") {
      if (pef > 0 && ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.addi.ventas += ptr;
      } else {
        metodos.addi.ventas += ptr > 0 ? ptr : total;
      }
    } else if (metodo === "sistecredito" || metodo === "sistecrédito") {
      if (pef > 0 && ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.sistecredito.ventas += ptr;
      } else {
        metodos.sistecredito.ventas += ptr > 0 ? ptr : total;
      }
    } else if (metodo === "mixto") {
      let efVal = pef;
      let trVal = ptr;
      if (efVal === 0 && trVal === 0) {
        efVal = total;
      }
      metodos.efectivo.ventas += efVal;
      metodos.transferencia.ventas += trVal;
      mixtoDetalle.count += 1;
      mixtoDetalle.efectivo += efVal;
      mixtoDetalle.transferencia += trVal;
      mixtoDetalle.total += efVal + trVal;
      const saldoRestante = total - (efVal + trVal);
      if (saldoRestante > 0.01) {
        metodos.credito.ventas += saldoRestante;
      }
    } else if (metodo === "credito" || metodo === "crédito") {
      if (pef > 0) metodos.efectivo.ventas += pef;
      if (ptr > 0) metodos.transferencia.ventas += ptr;
      const saldoCred = Math.max(0, total - pef - ptr);
      metodos.credito.ventas += saldoCred;
    } else {
      if (pef > 0 || ptr > 0) {
        metodos.efectivo.ventas += pef;
        metodos.transferencia.ventas += ptr;
      } else {
        metodos.efectivo.ventas += total;
      }
    }
  }

  const totalSeparadosFacturadosExcluidos = facturasSeparadoExcluidas.reduce(
    (acc, f) => acc + (Number(f.total) || 0),
    0
  );

  // Saldos adicionales por cambios de producto de facturas de días anteriores (evita doble conteo si la factura ya está en facturasDirectas)
  const facturasDirectasIds = new Set(facturasDirectas.map((f: any) => Number(f.id)));
  const cambiosExternos = (cambiosFactura || []).filter((c: any) => {
    const saldo = Number(c?.saldo_adicional) || 0;
    if (saldo <= 0) return false;
    const fYmd = obtenerFechaLocalYMD(c?.fecha);
    if (startDate && fYmd && fYmd < startDate) return false;
    if (endDate && fYmd && fYmd > endDate) return false;
    if (facturasDirectasIds.has(Number(c?.factura_original_id))) return false;
    return true;
  });

  let totalCambiosExternos = 0;
  for (const c of cambiosExternos) {
    const saldo = Number(c.saldo_adicional) || 0;
    totalCambiosExternos += saldo;
    ventasDirectasBrutas += saldo;
    const metodoNorm = String(c.metodo_pago || "Efectivo").trim().toLowerCase();
    if (metodoNorm === "transferencia") {
      metodos.transferencia.ventas += saldo;
    } else if (metodoNorm === "tarjeta") {
      metodos.tarjeta.ventas += saldo;
    } else if (metodoNorm === "addi") {
      metodos.addi.ventas += saldo;
    } else if (metodoNorm === "sistecredito" || metodoNorm === "sistecrédito") {
      metodos.sistecredito.ventas += saldo;
    } else {
      metodos.efectivo.ventas += saldo;
    }
  }
  totalCambiosExternos = redondear2(totalCambiosExternos);

  let abonosRecibidos = 0;
  let devolucionesSeparados = 0;
  let efectivoAbonosPositivos = 0;
  let devolucionesEfectivo = 0;
  let cantidadAbonosPositivos = 0;

  for (const a of abonos || []) {
    const monto = Number(a.monto) || 0;
    if (monto >= 0) {
      abonosRecibidos += monto;
      if (monto > 0) cantidadAbonosPositivos += 1;
    } else {
      devolucionesSeparados += Math.abs(monto);
    }

    const pef = a.pago_efectivo !== null && a.pago_efectivo !== undefined ? Number(a.pago_efectivo) : null;
    const ptr = a.pago_transferencia !== null && a.pago_transferencia !== undefined ? Number(a.pago_transferencia) : null;
    const metodoNorm = String(a.metodo_pago || "Efectivo")
      .replace(/^Devoluci[oó]n\s+/i, "")
      .trim()
      .toLowerCase();

    if (pef !== null && ptr !== null) {
      if (pef !== 0) {
        metodos.efectivo.abonos += pef;
        if (pef > 0) efectivoAbonosPositivos += pef;
        else devolucionesEfectivo += Math.abs(pef);
      }
      if (ptr !== 0) {
        if (metodoNorm === "tarjeta") {
          metodos.tarjeta.abonos += ptr;
        } else if (metodoNorm === "addi") {
          metodos.addi.abonos += ptr;
        } else if (metodoNorm === "sistecredito" || metodoNorm === "sistecrédito") {
          metodos.sistecredito.abonos += ptr;
        } else {
          metodos.transferencia.abonos += ptr;
        }
      }
      if (metodoNorm === "mixto" && monto > 0) {
        mixtoDetalle.count += 1;
        mixtoDetalle.efectivo += pef;
        mixtoDetalle.transferencia += ptr;
        mixtoDetalle.total += pef + ptr;
      }
    } else {
      // Registro histórico sin medio desglosado
      if (metodoNorm === "tarjeta") {
        metodos.tarjeta.abonos += monto;
      } else if (metodoNorm === "addi") {
        metodos.addi.abonos += monto;
      } else if (metodoNorm === "sistecredito" || metodoNorm === "sistecrédito") {
        metodos.sistecredito.abonos += monto;
      } else if (metodoNorm === "transferencia") {
        metodos.transferencia.abonos += monto;
      } else {
        metodos.efectivo.abonos += monto;
        if (monto > 0) efectivoAbonosPositivos += monto;
        else devolucionesEfectivo += Math.abs(monto);
      }
    }
  }

  (Object.keys(metodos) as Array<keyof typeof metodos>).forEach((key) => {
    metodos[key].ventas = redondear2(metodos[key].ventas);
    metodos[key].abonos = redondear2(metodos[key].abonos);
    metodos[key].total = redondear2(metodos[key].ventas + metodos[key].abonos);
  });

  const abonosNetos = redondear2(abonosRecibidos - devolucionesSeparados);
  ventasDirectasBrutas = redondear2(ventasDirectasBrutas);
  ivaVentasDirectas = redondear2(ivaVentasDirectas);

  // Fórmula solicitada: Total Ingresos = Ventas Directas + Abonos; Ventas Netas (Sin IVA) = Ventas Directas + Abonos - IVA
  const totalIngresosReales = redondear2(ventasDirectasBrutas + abonosNetos);
  const ventasNetasSinIva = redondear2(ventasDirectasBrutas + abonosNetos - ivaVentasDirectas);

  const movsManualesFiltrados = (movimientosCaja || []).filter((m: any) => {
    if (!esMovimientoManualCaja(m)) return false;
    const fYmd = obtenerFechaLocalYMD(m.fecha);
    if (startDate && fYmd && fYmd < startDate) return false;
    if (endDate && fYmd && fYmd > endDate) return false;
    return true;
  });

  const entradasManuales = movsManualesFiltrados.filter((m: any) => m.tipo === "Ingreso");
  const salidasManuales = movsManualesFiltrados.filter((m: any) => m.tipo === "Salida");

  const totalEntradasManuales = redondear2(
    entradasManuales.reduce((acc, m) => acc + Math.abs(Number(m.monto) || 0), 0)
  );
  const totalSalidasManuales = redondear2(
    salidasManuales.reduce((acc, m) => acc + Math.abs(Number(m.monto) || 0), 0)
  );
  const baseCajaTotal = redondear2(
    (sesionesCaja || []).reduce((acc, s) => acc + (Number(s.base_caja) || 0), 0)
  );

  const totalDigitalBancos = redondear2(
    metodos.transferencia.total +
    metodos.tarjeta.total +
    metodos.addi.total +
    metodos.sistecredito.total
  );

  const totalEnCajaFisica = redondear2(
    baseCajaTotal + metodos.efectivo.total + totalEntradasManuales - totalSalidasManuales
  );
  const totalGeneralConsolidado = redondear2(totalEnCajaFisica + totalDigitalBancos);

  return {
    facturasDirectas,
    facturasSeparadoExcluidas,
    totalSeparadosFacturadosExcluidos: redondear2(totalSeparadosFacturadosExcluidos),
    cambiosExternos,
    totalCambiosExternos,
    ventasDirectasBrutas,
    ivaVentasDirectas,
    abonosRecibidos: redondear2(abonosRecibidos),
    devolucionesSeparados: redondear2(devolucionesSeparados),
    abonosNetos,
    cantidadAbonosPositivos,
    efectivoAbonosPositivos: redondear2(efectivoAbonosPositivos),
    devolucionesEfectivo: redondear2(devolucionesEfectivo),
    totalIngresosReales,
    ventasNetasSinIva,
    metodosPago: metodos,
    mixtoDetalle: {
      count: mixtoDetalle.count,
      total: redondear2(mixtoDetalle.total),
      efectivo: redondear2(mixtoDetalle.efectivo),
      transferencia: redondear2(mixtoDetalle.transferencia),
    },
    baseCajaTotal,
    cantidadTurnosCaja: (sesionesCaja || []).length,
    entradasManuales,
    salidasManuales,
    totalEntradasManuales,
    totalSalidasManuales,
    totalDigitalBancos,
    totalEnCajaFisica,
    totalGeneralConsolidado,
  };
};

const obtenerPrecioUnitarioSeparadoItem = (itm: any): number => {
  if (itm?.precio_unitario !== undefined && itm?.precio_unitario !== null && !isNaN(Number(itm.precio_unitario))) {
    return Number(itm.precio_unitario);
  }
  const base = Number(itm?.precio_venta ?? itm?.precio_final ?? 0);
  const desc = Number(itm?.descuento ?? 0);
  return desc > 0 ? Math.round(base * (1 - desc / 100)) : base;
};

const parsearDetallesSeparado = (detallesJson: any): any[] => {
  if (Array.isArray(detallesJson)) return detallesJson;
  if (typeof detallesJson === "string") {
    try {
      const parsed = JSON.parse(detallesJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const construirFilasDetalleAbonosExcel = (listaAbonos: any[], separadosMap: Map<number, any>): any[][] => {
  const filas: any[][] = [];
  for (const a of listaAbonos || []) {
    const sep = separadosMap.get(Number(a.separado_id));
    const items = parsearDetallesSeparado(sep?.detalles_json);
    const tipoAbono = Number(a.monto || 0) < 0 ? "DEVOLUCIÓN" : "ABONO";
    const fechaFmt = a.fecha_pago ? new Date(a.fecha_pago).toLocaleString("es-CO", { timeZone: "America/Bogota" }) : "";
    const clienteNombre = Number(a.cliente_id) === 1 ? "Cliente Mostrador" : (a.cliente || sep?.cliente_nombre || "General");
    const cajeroNombre = a.cajero || sep?.cajero_nombre || "";
    const metodoPago = a.metodo_pago || "";
    const pagoEf = Number(a.pago_efectivo || 0);
    const pagoDig = Number(a.pago_transferencia || 0);
    const montoAbono = Number(a.monto || 0);
    const totalSeparado = Number(sep?.total ?? 0);
    const estadoSeparado = sep?.estado || "Pendiente";
    const saldoPendiente = estadoSeparado === "Anulado" ? 0 : Number(sep?.saldo_pendiente ?? 0);

    if (items.length === 0) {
      filas.push([
        a.id,
        tipoAbono,
        `SEP-${a.separado_id}`,
        fechaFmt,
        clienteNombre,
        cajeroNombre,
        metodoPago,
        pagoEf,
        pagoDig,
        "—",
        "Sin productos detallados",
        0,
        0,
        0,
        montoAbono,
        totalSeparado,
        saldoPendiente,
        estadoSeparado,
      ]);
    } else {
      for (const it of items) {
        const cant = Number(it.qty ?? it.cantidad ?? 1) || 0;
        const precioUnd = obtenerPrecioUnitarioSeparadoItem(it);
        filas.push([
          a.id,
          tipoAbono,
          `SEP-${a.separado_id}`,
          fechaFmt,
          clienteNombre,
          cajeroNombre,
          metodoPago,
          pagoEf,
          pagoDig,
          it.referencia || it.codigo || "S/R",
          it.nombre || it.producto || "Producto",
          cant,
          precioUnd,
          redondear2(cant * precioUnd),
          montoAbono,
          totalSeparado,
          saldoPendiente,
          estadoSeparado,
        ]);
      }
    }
  }
  return filas;
};

const construirFilasDetalleFacturasExcel = (listaFacturas: any[]): any[][] => {
  const filas: any[][] = [];
  for (const f of listaFacturas || []) {
    const numDoc = f.tipo_factura === "ELECTRONICA" ? `${f.prefijo || "FE"}-${f.consecutivo}` : `#${f.id}`;
    const fechaFmt = f.fecha ? new Date(f.fecha).toLocaleString("es-CO", { timeZone: "America/Bogota" }) : "";
    const clienteNombre = Number(f.cliente_id) === 1 ? "Cliente Mostrador" : (f.cliente || "Consumidor Final");
    const cajeroNombre = f.cajero || "";
    const metodoPago = f.metodo_pago || "";
    const pagoEf = Number(f.pago_efectivo || 0);
    const pagoDig = Number(f.pago_transferencia || 0);
    const ivaFactura = Number(f.iva || 0);
    const totalFactura = Number(f.total || 0);
    const estadoFactura = f.anulada ? "ANULADA" : "ACTIVA";
    const telefonoCliente = f.telefono || "";
    const items: any[] = Array.isArray(f.productos) ? f.productos : [];

    if (items.length === 0) {
      filas.push([
        f.id,
        f.tipo_factura || "POS",
        numDoc,
        fechaFmt,
        clienteNombre,
        cajeroNombre,
        metodoPago,
        pagoEf,
        pagoDig,
        "—",
        "Sin detalle",
        0,
        0,
        0,
        ivaFactura,
        totalFactura,
        estadoFactura,
        telefonoCliente,
      ]);
    } else {
      for (const it of items) {
        const cant = Number(it.cantidad) || 0;
        const precioUnd = Number(it.precio_unitario) || 0;
        filas.push([
          f.id,
          f.tipo_factura || "POS",
          numDoc,
          fechaFmt,
          clienteNombre,
          cajeroNombre,
          metodoPago,
          pagoEf,
          pagoDig,
          it.referencia || "S/R",
          it.nombre || "Producto",
          cant,
          precioUnd,
          redondear2(cant * precioUnd),
          ivaFactura,
          totalFactura,
          estadoFactura,
          telefonoCliente,
        ]);
      }
    }
  }
  return filas;
};

function Reportes() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Abonos States
  const [abonosData, setAbonosData] = useState<any>(null);
  const [loadingAbonos, setLoadingAbonos] = useState(false);

  // Filter States
  const [cajeros, setCajeros] = useState<any[]>([]);
  const [filtroCajero, setFiltroCajero] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [filtroTipo, setFiltroTipo] = useState(""); // "" | "1" | "0"
  const [filtroTipoFactura, setFiltroTipoFactura] = useState("Todas");
  const dInitial = new Date();
  const todayLocalInitial = `${dInitial.getFullYear()}-${String(dInitial.getMonth() + 1).padStart(2, '0')}-${String(dInitial.getDate()).padStart(2, '0')}`;

  const [startDate, setStartDate] = useState(todayLocalInitial);
  const [endDate, setEndDate] = useState(todayLocalInitial);

  const handleHoy = () => {
    const d = new Date();
    const todayLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setStartDate(todayLocal);
    setEndDate(todayLocal);
  };

  const [categoriasTienda, setCategoriasTienda] = useState<string[]>([]);

  const fetchSoldCategories = () => {
    const params = new URLSearchParams();
    if (filtroCajero) params.append("cajeroId", filtroCajero);
    if (filtroTipo) params.append("es_servicio", filtroTipo);
    if (filtroTipoFactura && filtroTipoFactura !== "Todas") params.append("tipo_factura", filtroTipoFactura);
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);

    API.get(`/reportes/categorias-vendidas?${params.toString()}`).then(res => {
      const cats = res.data;
      setCategoriasTienda(cats);
      // Si la categoría seleccionada ya no tiene ventas en este rango/cajero, la reseteamos
      if (filtroCategoria && !cats.includes(filtroCategoria)) {
        setFiltroCategoria("");
      }
    }).catch(console.error);
  };

  useEffect(() => {
    window.scrollTo(0, 0);
    API.get("/cajeros").then(res => setCajeros(res.data)).catch(console.error);
    fetchSoldCategories();
  }, []);

  const [paginatedProducts, setPaginatedProducts] = useState<any[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const fetchDetailedReport = (page = 1) => {
    const params = new URLSearchParams();
    if (filtroCajero) params.append("cajeroId", filtroCajero);
    if (filtroCategoria) params.append("categoria", filtroCategoria);
    if (filtroTipo) params.append("es_servicio", filtroTipo);
    if (filtroTipoFactura && filtroTipoFactura !== "Todas") params.append("tipo_factura", filtroTipoFactura);
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);
    params.append("page", page.toString());
    params.append("limit", "10");

    API.get(`/reportes/productos-vendidos?${params.toString()}`)
      .then(res => {
        setPaginatedProducts(res.data.data);
        setTotalPages(res.data.last_page);
        setTotalItems(res.data.total);
        setCurrentPage(res.data.page);
      })
      .catch(console.error);
  };

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filtroCajero) params.append("cajeroId", filtroCajero);
    if (filtroCategoria) params.append("categoria", filtroCategoria);
    if (filtroTipo) params.append("es_servicio", filtroTipo);
    if (filtroTipoFactura && filtroTipoFactura !== "Todas") params.append("tipo_factura", filtroTipoFactura);
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);

    API.get(`/reportes/dashboard?${params.toString()}`)
      .then(res => {
        setData(res.data);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });

    fetchDetailedReport(1);
    fetchSoldCategories();
  }, [filtroCajero, filtroCategoria, filtroTipo, filtroTipoFactura, startDate, endDate]);

  useEffect(() => {
    let cancelado = false;
    const formatoValido = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

    if (!formatoValido(startDate) || !formatoValido(endDate) || startDate > endDate) {
      setAbonosData(null);
      setLoadingAbonos(false);
      return;
    }

    setLoadingAbonos(true);
    const params = new URLSearchParams();
    if (filtroCajero) params.append("cajeroId", filtroCajero);
    params.append("startDate", startDate);
    params.append("endDate", endDate);

    API.get(`/reportes/abonos-separados?${params.toString()}`)
      .then(res => {
        if (!cancelado) {
          setAbonosData(res.data);
        }
      })
      .catch(err => {
        if (!cancelado) console.error(err);
      })
      .finally(() => {
        if (!cancelado) setLoadingAbonos(false);
      });

    return () => {
      cancelado = true;
    };
  }, [filtroCajero, startDate, endDate]);

  // ─── Estados de Consolidación de Caja, Métodos de Pago y Movimientos ──────
  const [facturasPeriodo, setFacturasPeriodo] = useState<any[]>([]);
  const [cambiosPeriodo, setCambiosPeriodo] = useState<any[]>([]);
  const [sesionesCajaPeriodo, setSesionesCajaPeriodo] = useState<any[]>([]);
  const [movimientosCajaPeriodo, setMovimientosCajaPeriodo] = useState<any[]>([]);
  const [loadingConsolidado, setLoadingConsolidado] = useState(false);
  const [exportandoCuadre, setExportandoCuadre] = useState(false);

  useEffect(() => {
    let cancelado = false;

    const cargarConsolidadoPeriodo = async () => {
      if (!startDate || !endDate) return;
      setLoadingConsolidado(true);
      try {
        // 1. Obtener todas las facturas del rango (paginado para no cortar registros)
        let todasFacturas: any[] = [];
        let p = 1;
        let lastPage = 1;
        do {
          const params = new URLSearchParams({
            startDate,
            endDate,
            filtro: "Todas",
            tipo_factura: filtroTipoFactura || "Todas",
            page: String(p),
            limit: "200",
          });
          const resV = await API.get(`/ventas?${params.toString()}`);
          if (cancelado) return;
          const lote = resV.data?.data ?? (Array.isArray(resV.data) ? resV.data : []);
          lastPage = resV.data?.last_page ?? 1;
          todasFacturas = [...todasFacturas, ...lote];
          p += 1;
        } while (p <= lastPage && p <= 50);

        // 2. Obtener sesiones de caja del rango
        const cajeroObj = filtroCajero
          ? cajeros.find((c: any) => String(c.id) === String(filtroCajero))
          : null;
        const cajaParams = new URLSearchParams({ desde: startDate, hasta: endDate });
        if (cajeroObj?.usuario_id) {
          cajaParams.append("usuario_id", String(cajeroObj.usuario_id));
        }

        let sesiones: any[] = [];
        const cajeroSinUsuarioCaja = Boolean(filtroCajero && cajeroObj && !cajeroObj.usuario_id);
        if (!cajeroSinUsuarioCaja) {
          try {
            const resCaja = await API.get(`/caja/reportes?${cajaParams.toString()}`);
            if (cancelado) return;
            sesiones = Array.isArray(resCaja.data) ? resCaja.data : [];
          } catch (errCaja) {
            console.error("Error cargando sesiones de caja:", errCaja);
            sesiones = [];
          }
        }

        // 3. Obtener movimientos manuales (Entradas/Salidas) por sesión en lotes controlados
        const todosMovs: any[] = [];
        const CHUNK_SIZE = 8;
        for (let i = 0; i < sesiones.length; i += CHUNK_SIZE) {
          if (cancelado) return;
          const slice = sesiones.slice(i, i + CHUNK_SIZE);
          const respuestas = await Promise.all(
            slice.map((s: any) =>
              API.get(`/caja/movimientos/${s.id}`)
                .then((r) =>
                  (Array.isArray(r.data) ? r.data : []).map((m: any) => ({
                    ...m,
                    username: s.username || "General",
                    sesion_id: s.id,
                  }))
                )
                .catch(() => [])
            )
          );
          respuestas.forEach((arr) => todosMovs.push(...arr));
        }

        // 3b. Obtener cambios de producto del periodo (para saldos de facturas de días anteriores)
        let cambiosLista: any[] = [];
        try {
          const cambiosParams = new URLSearchParams({ startDate, endDate });
          if (filtroCajero) cambiosParams.append("cajeroId", filtroCajero);
          const resCambios = await API.get(`/reportes/cambios-factura?${cambiosParams.toString()}`);
          if (cancelado) return;
          cambiosLista = Array.isArray(resCambios.data) ? resCambios.data : [];
        } catch (errCambios) {
          console.error("Error cargando cambios de factura:", errCambios);
          cambiosLista = [];
        }

        if (!cancelado) {
          setFacturasPeriodo(todasFacturas);
          setCambiosPeriodo(cambiosLista);
          setSesionesCajaPeriodo(sesiones);
          setMovimientosCajaPeriodo(todosMovs);
        }
      } catch (err) {
        console.error("Error consolidando reporte general:", err);
      } finally {
        if (!cancelado) setLoadingConsolidado(false);
      }
    };

    cargarConsolidadoPeriodo();
    return () => {
      cancelado = true;
    };
  }, [startDate, endDate, filtroTipoFactura, filtroCajero, cajeros]);

  const cajeroNombreSeleccionado = useMemo(() => {
    if (!filtroCajero) return "";
    const found = cajeros.find((c: any) => String(c.id) === String(filtroCajero));
    return found?.nombre || "";
  }, [filtroCajero, cajeros]);

  const abonosFiltradosPeriodo = useMemo(() => {
    const lista = Array.isArray(abonosData?.detalleAbonos) ? abonosData.detalleAbonos : [];
    return lista.filter((a: any) => {
      const fYmd = obtenerFechaLocalYMD(a?.fecha_pago);
      if (startDate && fYmd && fYmd < startDate) return false;
      if (endDate && fYmd && fYmd > endDate) return false;
      return true;
    });
  }, [abonosData, startDate, endDate]);

  const resumenAbonosPeriodo = useMemo(() => {
    const porCajeroMap = new Map<string, { nombre: string; cantidad_abonos: number; dinero_recaudado: number }>();
    let totalAbonos = 0;

    for (const a of abonosFiltradosPeriodo) {
      const monto = Number(a?.monto) || 0;
      totalAbonos += monto;
      const nombreCajero = String(a?.cajero || "General");
      const prev = porCajeroMap.get(nombreCajero);
      if (prev) {
        prev.cantidad_abonos += 1;
        prev.dinero_recaudado = redondear2(prev.dinero_recaudado + monto);
      } else {
        porCajeroMap.set(nombreCajero, {
          nombre: nombreCajero,
          cantidad_abonos: 1,
          dinero_recaudado: redondear2(monto),
        });
      }
    }

    const abonosPorCajero = Array.from(porCajeroMap.values()).sort(
      (x, y) => y.dinero_recaudado - x.dinero_recaudado
    );

    return {
      total_abonos: redondear2(totalAbonos),
      cantidad_abonos: abonosFiltradosPeriodo.length,
      abonosPorCajero,
      detalleAbonos: abonosFiltradosPeriodo,
      abonosPorCategoria: abonosFiltradosPeriodo.length > 0 ? (abonosData?.abonosPorCategoria || []) : [],
    };
  }, [abonosFiltradosPeriodo, abonosData]);

  const consolidado = useMemo(() => {
    return calcularConsolidadoGeneral({
      facturas: facturasPeriodo,
      abonos: abonosFiltradosPeriodo,
      cambiosFactura: cambiosPeriodo,
      sesionesCaja: sesionesCajaPeriodo,
      movimientosCaja: movimientosCajaPeriodo,
      cajeroNombreFiltro: cajeroNombreSeleccionado,
      startDate,
      endDate,
    });
  }, [
    facturasPeriodo,
    abonosFiltradosPeriodo,
    cambiosPeriodo,
    sesionesCajaPeriodo,
    movimientosCajaPeriodo,
    cajeroNombreSeleccionado,
    startDate,
    endDate,
  ]);

  const tieneFiltroProductoActivo = Boolean(filtroCategoria || filtroTipo);

  const handleExportCuadreGeneralExcel = async () => {
    setExportandoCuadre(true);
    try {
      // 1. Consultar facturas del periodo con detalle de productos (includeItems=true)
      let facturasConProductos: any[] = [];
      let p = 1;
      let lastPage = 1;
      do {
        const params = new URLSearchParams({
          startDate,
          endDate,
          filtro: "Todas",
          tipo_factura: filtroTipoFactura || "Todas",
          page: String(p),
          limit: "200",
          includeItems: "true",
        });
        const resV = await API.get(`/ventas?${params.toString()}`);
        const lote = resV.data?.data ?? (Array.isArray(resV.data) ? resV.data : []);
        lastPage = resV.data?.last_page ?? 1;
        facturasConProductos = [...facturasConProductos, ...lote];
        p += 1;
      } while (p <= lastPage && p <= 50);

      const filtroCajeroNorm = (cajeroNombreSeleccionado || "").trim().toLowerCase();
      const facturasFiltradas = filtroCajeroNorm
        ? facturasConProductos.filter((f: any) => String(f?.cajero || "").trim().toLowerCase() === filtroCajeroNorm)
        : facturasConProductos;

      const facturasDirectasConItems = facturasFiltradas.filter((f: any) => !esFacturaSeparadoCompletado(f));
      const facturasSeparadoConItems = facturasFiltradas.filter((f: any) => esFacturaSeparadoCompletado(f));

      // 2. Consultar separados para obtener el detalle de productos, total, saldo y estado de cada abono
      const separadosMap = new Map<number, any>();
      const listaAbonos = abonosFiltradosPeriodo;
      if (listaAbonos.length > 0) {
        try {
          const resSep = await API.get("/separados");
          const listaSep = Array.isArray(resSep.data) ? resSep.data : (resSep.data?.data || []);
          for (const s of listaSep) {
            separadosMap.set(Number(s.id), s);
          }
        } catch (errSep) {
          console.error("Error cargando detalle de separados para Excel:", errSep);
        }
      }

      const filas: any[][] = [];
      const fechaHoyGen = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota" });

      filas.push(["REPORTE GENERAL Y CUADRE DE CAJA CONSOLIDADO"]);
      filas.push([
        "Rango de Fechas",
        `${startDate} al ${endDate}`,
        "Cajero",
        cajeroNombreSeleccionado || "TODOS",
        "Tipo Factura",
        filtroTipoFactura,
        "Generado",
        fechaHoyGen,
      ]);
      filas.push([]);

      // 1. Resumen Financiero
      filas.push(["1. RESUMEN FINANCIERO (FLUJO REAL DE CAJA)"]);
      filas.push(["Concepto", "Valor ($)", "Observación"]);
      filas.push(["Ventas Directas (Con IVA)", consolidado.ventasDirectasBrutas, `${consolidado.facturasDirectas.length} facturas directas${consolidado.totalCambiosExternos > 0 ? ` + ${consolidado.cambiosExternos.length} saldo(s) por cambio de facturas anteriores (${formatCOP(consolidado.totalCambiosExternos)})` : ""} (excluye cierres de separado)`]);
      filas.push(["(+) Abonos de Separados Recibidos", consolidado.abonosRecibidos, `${consolidado.cantidadAbonosPositivos} abonos ingresados en el rango`]);
      if (consolidado.devolucionesSeparados > 0) {
        filas.push(["(-) Devoluciones de Separados", -consolidado.devolucionesSeparados, "Dinero devuelto por separados anulados"]);
      }
      filas.push(["(=) Total Ingresos Reales (Con IVA)", consolidado.totalIngresosReales, "Ventas Directas + Abonos Netos"]);
      filas.push(["(-) IVA Recaudado", -consolidado.ivaVentasDirectas, "IVA de ventas directas"]);
      filas.push(["(=) VENTAS NETAS SIN IVA (Ventas Directas + Abonos - IVA)", consolidado.ventasNetasSinIva, "Cálculo automático sin sumar cierres de separado"]);
      if (consolidado.facturasSeparadoExcluidas.length > 0) {
        filas.push([
          "Informativo: Separados Finalizados (No sumados)",
          consolidado.totalSeparadosFacturadosExcluidos,
          `${consolidado.facturasSeparadoExcluidas.length} facturas con método 'Separado' excluidas para evitar doble conteo`,
        ]);
      }
      filas.push([]);

      // 2. Sumatoria por Método de Pago
      filas.push(["2. SUMATORIA TOTAL POR MÉTODO DE PAGO (VENTAS + ABONOS)"]);
      filas.push(["Método de Pago", "Ventas Directas ($)", "Abonos Separados ($)", "Total Recaudado ($)"]);
      filas.push(["Efectivo (incl. parte efectivo Mixto)", consolidado.metodosPago.efectivo.ventas, consolidado.metodosPago.efectivo.abonos, consolidado.metodosPago.efectivo.total]);
      filas.push(["Transferencia (incl. parte digital Mixto)", consolidado.metodosPago.transferencia.ventas, consolidado.metodosPago.transferencia.abonos, consolidado.metodosPago.transferencia.total]);
      filas.push(["Tarjeta", consolidado.metodosPago.tarjeta.ventas, consolidado.metodosPago.tarjeta.abonos, consolidado.metodosPago.tarjeta.total]);
      filas.push(["Addi", consolidado.metodosPago.addi.ventas, consolidado.metodosPago.addi.abonos, consolidado.metodosPago.addi.total]);
      filas.push(["Sistecrédito", consolidado.metodosPago.sistecredito.ventas, consolidado.metodosPago.sistecredito.abonos, consolidado.metodosPago.sistecredito.total]);
      if (consolidado.metodosPago.credito.total > 0) {
        filas.push(["Crédito / CxC (Pendiente)", consolidado.metodosPago.credito.ventas, consolidado.metodosPago.credito.abonos, consolidado.metodosPago.credito.total]);
      }
      filas.push(["TOTAL MÉTODOS DE PAGO", consolidado.ventasDirectasBrutas, consolidado.abonosNetos, consolidado.totalIngresosReales]);
      if (consolidado.mixtoDetalle.count > 0) {
        filas.push([
          `Desglose informativo Pagos Mixtos (${consolidado.mixtoDetalle.count})`,
          consolidado.mixtoDetalle.efectivo,
          consolidado.mixtoDetalle.transferencia,
          consolidado.mixtoDetalle.total,
          "Ya distribuido arriba en Efectivo y Transferencia",
        ]);
      }
      filas.push([]);

      // 3. Resumen Detallado de Caja
      filas.push(["3. RESUMEN DETALLADO DE CAJA (CUADRE EXACTO)"]);
      filas.push(["Concepto", "Valor ($)"]);
      filas.push([`(+) Base Inicial de Caja (${consolidado.cantidadTurnosCaja} turno(s))`, consolidado.baseCajaTotal]);
      filas.push(["(+) Efectivo por Ventas Directas", consolidado.metodosPago.efectivo.ventas]);
      filas.push(["(+) Efectivo por Abonos de Separados", consolidado.efectivoAbonosPositivos]);
      if (consolidado.devolucionesEfectivo > 0) {
        filas.push(["(-) Devoluciones de Separados en Efectivo", -consolidado.devolucionesEfectivo]);
      }
      filas.push(["(+) Entradas Manuales de Dinero", consolidado.totalEntradasManuales]);
      filas.push(["(-) Salidas / Gastos Manuales de Dinero", -consolidado.totalSalidasManuales]);
      filas.push(["(=) TOTAL EXACTO EN CAJA (EFECTIVO FÍSICO)", consolidado.totalEnCajaFisica]);
      filas.push(["(+) Total Bancos / Plataformas Digitales", consolidado.totalDigitalBancos]);
      filas.push(["(=) GRAN TOTAL CONSOLIDADO (CAJA + DIGITAL)", consolidado.totalGeneralConsolidado]);
      filas.push([]);

      // 4. Entradas y Salidas Manuales
      filas.push(["4. DETALLE DE ENTRADAS Y SALIDAS DE DINERO"]);
      filas.push(["Fecha / Hora", "Cajero", "Tipo", "Descripción / Motivo", "Monto ($)"]);
      const todosMovs = [...consolidado.entradasManuales, ...consolidado.salidasManuales].sort(
        (a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
      );
      if (todosMovs.length === 0) {
        filas.push(["Sin entradas ni salidas manuales registradas en este rango"]);
      } else {
        todosMovs.forEach((m: any) => {
          const monto = Math.abs(Number(m.monto) || 0);
          filas.push([
            m.fecha ? new Date(m.fecha).toLocaleString("es-CO", { timeZone: "America/Bogota" }) : "",
            m.username || "General",
            m.tipo === "Ingreso" ? "ENTRADA (+)" : "SALIDA (-)",
            m.descripcion || "",
            m.tipo === "Ingreso" ? monto : -monto,
          ]);
        });
      }
      filas.push([]);

      // 5. Abonos de Separados (Detallado por Producto)
      filas.push(["5. ABONOS DE SEPARADOS DEL PERIODO (DETALLADO POR PRODUCTO)"]);
      filas.push([
        "ID Abono",
        "Tipo",
        "Separado",
        "Fecha",
        "Cliente",
        "Cajero",
        "Método",
        "Efectivo ($)",
        "Digital ($)",
        "Referencia Producto",
        "Producto",
        "Cantidad",
        "Precio Unitario ($)",
        "Subtotal Producto ($)",
        "Monto Abono ($)",
        "Total Separado ($)",
        "Saldo Pendiente ($)",
        "Estado Separado",
      ]);
      const filasAbonosDetalladas = construirFilasDetalleAbonosExcel(listaAbonos, separadosMap);
      if (filasAbonosDetalladas.length === 0) {
        filas.push(["Sin abonos de separados en este rango"]);
      } else {
        filasAbonosDetalladas.forEach((r) => filas.push(r));
      }
      filas.push([]);

      // 6. Facturas de Venta Directa (Detallado por Producto)
      filas.push(["6. FACTURAS DE VENTA DIRECTA DEL PERIODO (DETALLADO POR PRODUCTO)"]);
      filas.push([
        "ID Factura",
        "Tipo",
        "Número",
        "Fecha",
        "Cliente",
        "Cajero",
        "Método",
        "Efectivo ($)",
        "Digital ($)",
        "Referencia Producto",
        "Producto",
        "Cantidad",
        "Precio Unitario ($)",
        "Subtotal Producto ($)",
        "IVA Factura ($)",
        "Total Factura ($)",
        "Estado",
        "Teléfono Cliente",
      ]);
      const filasFacturasDetalladas = construirFilasDetalleFacturasExcel(facturasDirectasConItems);
      if (filasFacturasDetalladas.length === 0) {
        filas.push(["Sin facturas directas en este rango"]);
      } else {
        filasFacturasDetalladas.forEach((r) => filas.push(r));
      }

      // 7. Informativo: Separados Finalizados (si hubo en el rango)
      if (facturasSeparadoConItems.length > 0) {
        filas.push([]);
        filas.push(["7. SEPARADOS FINALIZADOS DEL PERIODO (INFORMATIVO — NO SUMADOS AL RECAUDO)"]);
        filas.push([
          "ID Factura",
          "Tipo",
          "Número",
          "Fecha",
          "Cliente",
          "Cajero",
          "Método",
          "Efectivo ($)",
          "Digital ($)",
          "Referencia Producto",
          "Producto",
          "Cantidad",
          "Precio Unitario ($)",
          "Subtotal Producto ($)",
          "IVA Factura ($)",
          "Total Factura ($)",
          "Estado",
          "Teléfono Cliente",
        ]);
        construirFilasDetalleFacturasExcel(facturasSeparadoConItems).forEach((r) => filas.push(r));
      }

      const ws = XLSX.utils.aoa_to_sheet(filas);
      ws["!cols"] = [
        { wch: 46 }, // A: ID / Concepto
        { wch: 16 }, // B: Tipo / Valor
        { wch: 18 }, // C: Número / Separado
        { wch: 24 }, // D: Fecha
        { wch: 28 }, // E: Cliente
        { wch: 24 }, // F: Cajero
        { wch: 16 }, // G: Método
        { wch: 15 }, // H: Efectivo
        { wch: 15 }, // I: Digital
        { wch: 18 }, // J: Referencia Producto
        { wch: 36 }, // K: Producto
        { wch: 10 }, // L: Cantidad
        { wch: 18 }, // M: Precio Unitario
        { wch: 18 }, // N: Subtotal Producto
        { wch: 16 }, // O: Monto Abono / IVA Factura
        { wch: 18 }, // P: Total Separado / Total Factura
        { wch: 16 }, // Q: Saldo Pendiente / Estado
        { wch: 18 }, // R: Estado Separado / Teléfono
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Cuadre General y Caja");
      XLSX.writeFile(wb, `Cuadre_General_Caja_${startDate}_al_${endDate}.xlsx`);
    } catch (err) {
      console.error("Error exportando cuadre general:", err);
      alert("Error al generar el Excel consolidado de cuadre general.");
    } finally {
      setExportandoCuadre(false);
    }
  };

  const handleExportVentasExcel = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filtroCajero) params.append("cajeroId", filtroCajero);
      if (filtroCategoria) params.append("categoria", filtroCategoria);
      if (filtroTipo) params.append("es_servicio", filtroTipo);
      if (filtroTipoFactura && filtroTipoFactura !== "Todas") params.append("tipo_factura", filtroTipoFactura);
      if (startDate) params.append("startDate", startDate);
      if (endDate) params.append("endDate", endDate);
      params.append("limit", "5000"); // Obtenemos un lote grande para el reporte global

      const res = await API.get(`/reportes/productos-vendidos?${params.toString()}`);
      const allData = res.data.data || [];

      if (allData.length === 0) return alert("No hay datos para exportar.");

      // 1. Mapeo profesional de datos
      const excelData = allData.map((p: any) => ({
        "FECHA": new Date(p.fecha).toLocaleDateString(),
        "HORA": new Date(p.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        "PRODUCTO / SERVICIO": p.producto,
        "CATEGORÍA": p.categoria || "N/A",
        "TIPO": p.es_servicio ? "⚡ SERVICIO" : "📦 PRODUCTO",
        "CLIENTE": p.cliente_id === 1 ? "MOSTRADOR" : (p.cliente || "GENERAL"),
        "CAJERO / ASESOR": p.cajero,
        "CANTIDAD": p.cantidad,
        "VENTA UNITARIA ($)": p.precio_unitario,
        "VENTA TOTAL ($)": p.subtotal,
        "COMISIÓN ($)": p.comision || 0,
        "UTILIDAD (GANANCIA) ($)": p.utilidad,
        "TIPO DOCUMENTO": p.tipo_factura === 'ELECTRONICA' ? 'Factura Electrónica' : 'Factura POS',
        "ESTADO": "CONFIRMADO"
      }));

      // 2. Crear Libro
      const worksheet = XLSX.utils.json_to_sheet(excelData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Ventas Detalladas");

      // 3. Ajustar Columnas
      const columnWidths = [
        { wch: 15 }, // Fecha
        { wch: 12 }, // Hora
        { wch: 45 }, // Producto
        { wch: 20 }, // Categoria
        { wch: 15 }, // Tipo
        { wch: 25 }, // Cliente
        { wch: 20 }, // Cajero
        { wch: 10 }, // Cantidad
        { wch: 20 }, // Venta Unit
        { wch: 20 }, // Venta Total
        { wch: 18 }, // Comision
        { wch: 20 }, // Utilidad
        { wch: 20 }, // Tipo Documento
        { wch: 15 }  // Estado
      ];
      worksheet['!cols'] = columnWidths;

      XLSX.writeFile(workbook, `REPORTE_VENTAS_DETALLADAS_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) {
      console.error(err);
      alert("Error generando reporte de ventas.");
    } finally {
      setLoading(false);
    }
  };

  const handleExportCajaExcel = () => {
    if (reportesCaja.length === 0) return alert("No hay datos de caja para exportar.");

    const excelData = reportesCaja.map(r => ({
      "ID SESIÓN": r.id,
      "CAJERO": r.username,
      "FECHA APERTURA": new Date(r.fecha_apertura).toLocaleString(),
      "FECHA CIERRE": r.fecha_cierre ? new Date(r.fecha_cierre).toLocaleString() : "ABIERTA",
      "EFECTIVO RECAUDADO": r.total_efectivo || 0,
      "BASE INICIAL": r.base_caja,
      "DIGITAL / APPS": r.total_transferencia || 0,
      "INGRESOS MANUALES": r.total_ingresos || 0,
      "SALIDAS MANUALES": r.total_salidas || 0,
      "DINERO REPORTADO": r.dinero_reportado,
      "DIFERENCIA (FALTANTE/SOBRANTE)": r.diferencia,
      "ESTADO CIERRE": r.estado,
      "BALANCE FINAL EN CAJA": (r.total_efectivo || 0) + r.base_caja + (r.total_ingresos || 0) - (r.total_salidas || 0)
    }));

    const worksheet = XLSX.utils.json_to_sheet(excelData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Control de Caja");

    const columnWidths = [
      { wch: 10 }, { wch: 20 }, { wch: 25 }, { wch: 25 },
      { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 15 },
      { wch: 15 }, { wch: 20 }, { wch: 25 }, { wch: 15 }, { wch: 25 }
    ];
    worksheet['!cols'] = columnWidths;

    XLSX.writeFile(workbook, `REPORTE_CONTROL_CAJA_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const [activeTab, setActiveTab] = useState<"general" | "caja" | "financiero">("general");

  const [dataFinanciera, setDataFinanciera] = useState<any>(null);
  const [loadingFinanciero, setLoadingFinanciero] = useState(false);

  const fetchFinanciero = () => {
    setLoadingFinanciero(true);
    const params = new URLSearchParams();
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);

    API.get(`/reportes/financiero?${params.toString()}`).then(res => {
      setDataFinanciera(res.data);
      setLoadingFinanciero(false);
    }).catch(err => {
      console.error(err);
      setLoadingFinanciero(false);
    });
  };

  useEffect(() => {
    if (activeTab === "financiero") {
      fetchFinanciero();
    }
  }, [activeTab, startDate, endDate]);

  // Caja Report States
  const [reportesCaja, setReportesCaja] = useState<any[]>([]);
  const [loadingCaja, setLoadingCaja] = useState(false);
  const [filtrosCaja, setFiltrosCaja] = useState({ desde: todayLocalInitial, hasta: todayLocalInitial, usuarioId: '', estado: '' });
  const [expandedCajaRow, setExpandedCajaRow] = useState<number | null>(null);
  const [movimientosDetalle, setMovimientosDetalle] = useState<any[]>([]);
  const [loadingMovs, setLoadingMovs] = useState(false);

  const toggleDetails = async (sesionId: number) => {
    if (expandedCajaRow === sesionId) {
      setExpandedCajaRow(null);
      return;
    }

    setExpandedCajaRow(sesionId);
    setLoadingMovs(true);
    try {
      const res = await API.get(`/caja/movimientos/${sesionId}`);
      setMovimientosDetalle(res.data);
    } catch (error) {
      console.error(error);
      setMovimientosDetalle([]);
    } finally {
      setLoadingMovs(false);
    }
  };

  const fetchReportesCaja = async () => {
    setLoadingCaja(true);
    try {
      let url = '/caja/reportes?';
      if (filtrosCaja.desde) url += `desde=${filtrosCaja.desde}&`;
      if (filtrosCaja.hasta) url += `hasta=${filtrosCaja.hasta}&`;
      if (filtrosCaja.usuarioId) url += `usuario_id=${filtrosCaja.usuarioId}&`;
      if (filtrosCaja.estado) url += `estado=${filtrosCaja.estado}&`;
      const res = await API.get(url);
      setReportesCaja(res.data);
    } catch (error) {
      console.error("Error fetching reportes caja:", error);
    } finally {
      setLoadingCaja(false);
    }
  };

  useEffect(() => {
    if (activeTab === "caja") {
      fetchReportesCaja();
    }
  }, [activeTab, filtrosCaja]);

  const printCajaRef = useRef<HTMLDivElement>(null);
  const [cierreDataPrint, setCierreDataPrint] = useState<any>(null);
  const [empresaData, setEmpresaData] = useState<any>(null);

  useEffect(() => {
    API.get("/empresa").then(res => setEmpresaData(res.data)).catch(console.error);
  }, []);

  const reactToPrintCajaFn = useReactToPrint({ contentRef: printCajaRef });

  const handleImprimirCaja = (r: any, e: React.MouseEvent) => {
    e.stopPropagation();
    setCierreDataPrint({
      cajero_nombre: r.username || 'General',
      base_caja: parseFloat(r.base_caja || 0),
      total_ventas: parseFloat(r.total_efectivo || 0) + parseFloat(r.total_transferencia || 0),
      total_efectivo: parseFloat(r.total_efectivo || 0),
      total_transferencia: parseFloat(r.total_transferencia || 0),
      total_ingresos: parseFloat(r.total_ingresos || 0),
      total_salidas: parseFloat(r.total_salidas || 0),
      valor_esperado: parseFloat(r.base_caja || 0) + parseFloat(r.total_efectivo || 0) + parseFloat(r.total_ingresos || 0) - parseFloat(r.total_salidas || 0),
      valor_reportado: parseFloat(r.dinero_reportado || 0),
      diferencia: parseFloat(r.diferencia || 0),
      fecha_apertura: r.fecha_apertura,
      fecha_cierre: r.fecha_cierre || new Date().toISOString()
    });
  };

  useEffect(() => {
    if (cierreDataPrint) {
      reactToPrintCajaFn();
    }
  }, [cierreDataPrint, reactToPrintCajaFn]);

  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

  return (
    <div className="max-w-[1400px] mx-auto animate-in fade-in duration-700 pb-20">

      <div className="flex gap-4 mb-8 no-print">
        <button
          onClick={() => setActiveTab("general")}
          className={`px-8 py-3 rounded-2xl font-medium text-xs uppercase tracking-widest transition-all ${activeTab === "general" ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-100' : 'bg-white text-slate-400 border border-slate-100 hover:bg-slate-50'}`}
        >
          📈 Analítica General
        </button>
        <button
          onClick={() => setActiveTab("caja")}
          className={`px-8 py-3 rounded-2xl font-medium text-xs uppercase tracking-widest transition-all ${activeTab === "caja" ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-100' : 'bg-white text-slate-400 border border-slate-100 hover:bg-slate-50'}`}
        >
          💰 Control de Caja
        </button>
        <button
          onClick={() => setActiveTab("financiero")}
          className={`px-8 py-3 rounded-2xl font-medium text-xs uppercase tracking-widest transition-all ${activeTab === "financiero" ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-100' : 'bg-white text-slate-400 border border-slate-100 hover:bg-slate-50'}`}
        >
          🏦 Panel Financiero
        </button>
      </div>

      {activeTab === "general" && (
        <>
          {/* Header & Filters Section */}
          <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-8 mb-12 pb-8 border-b border-slate-200">
            <div className="space-y-1">
              <h1 className="text-4xl tracking-tight text-slate-900 bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-slate-500">
                Inteligencia de Negocios
              </h1>
              <p className="text-slate-500 font-medium text-lg">Reportes financieros avanzados y análisis de recaudación en tiempo real.</p>
            </div>

            <div className="w-full xl:w-auto bg-white p-6 rounded-[32px] border border-slate-200 shadow-xl shadow-slate-100/50 flex flex-col md:flex-row gap-6 no-print">
              <div className="flex flex-wrap md:flex-nowrap gap-4 items-end">
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Rango de Fechas</label>
                  <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-2xl border border-slate-100">
                    <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-transparent px-3 py-2 text-sm outline-none text-slate-700" />
                    <span className="text-slate-300">→</span>
                    <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="bg-transparent px-3 py-2 text-sm outline-none text-slate-700" />
                    <button onClick={handleHoy} className="px-4 py-2 bg-white text-indigo-600 text-[10px] rounded-xl shadow-sm border border-slate-100 hover:bg-indigo-50 transition-colors uppercase">Hoy</button>
                  </div>
                </div>

                <div className="space-y-1 flex-1 min-w-[200px]">
                  <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Cajero</label>
                  <select value={filtroCajero} onChange={e => setFiltroCajero(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm text-slate-700 focus:bg-white outline-none">
                    <option value="">TODOS LOS CAJEROS</option>
                    {cajeros.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                </div>

                <div className="space-y-1 flex-1 min-w-[200px]">
                  <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Categoría</label>
                  <select value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm text-slate-700 focus:bg-white outline-none">
                    <option value="">TODAS LAS CATEGORÍAS</option>
                    {categoriasTienda.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                  </select>
                </div>

                <div className="space-y-1 flex-1 min-w-[150px]">
                  <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Clasificación</label>
                  <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm text-slate-700 focus:bg-white outline-none">
                    <option value="">📦 TODOS LOS ÍTEMS</option>

                    <option value="0">🛒 SOLO PRODUCTOS</option>
                    <option value="1">⚡ SOLO SERVICIOS</option>
                  </select>
                </div>

                <div className="space-y-1 flex-1 min-w-[180px]">
                  <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Tipo de Factura</label>
                  <select value={filtroTipoFactura} onChange={e => setFiltroTipoFactura(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm text-slate-700 focus:bg-white outline-none">
                    <option value="Todas">📄 TODOS LOS TIPOS</option>
                    <option value="POS">💵 SOLO POS</option>
                    <option value="ELECTRONICA">⚡ SOLO ELECTRÓNICA</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {loading || !data ? (
            <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
              <div className="w-12 h-12 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
              <p className="text-slate-500 font-medium uppercase tracking-[0.2em] text-xs">Extrayendo métricas millonarias...</p>
            </div>
          ) : (
            <div className="space-y-12">

              {/* Main Metric Cards - Executive Suite */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-indigo-500 mb-2 block">
                      {tieneFiltroProductoActivo ? "Total Ventas Filtradas (Con IVA)" : "Total Ingresos a Caja (Con IVA)"}
                    </span>
                    <div className="text-3xl text-indigo-700 tracking-tighter truncate">
                      {loadingConsolidado && !tieneFiltroProductoActivo
                        ? "Calculando..."
                        : formatCOP(tieneFiltroProductoActivo ? (data.general.total_ingresos || 0) : consolidado.totalIngresosReales)}
                    </div>
                    {!tieneFiltroProductoActivo ? (
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-lg text-[10px] uppercase font-medium">
                          Ventas: {formatCOP(consolidado.ventasDirectasBrutas)}
                        </span>
                        <span className="px-2.5 py-1 bg-purple-50 text-purple-700 rounded-lg text-[10px] uppercase font-medium">
                          Abonos Sep.: {formatCOP(consolidado.abonosNetos)}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-4 flex items-center gap-2">
                        <span className="px-2 py-1 bg-indigo-50 text-indigo-600 rounded-lg text-[10px] uppercase italic">Filtro Producto / Categoría</span>
                      </div>
                    )}
                    {!tieneFiltroProductoActivo && consolidado.facturasSeparadoExcluidas.length > 0 && (
                      <div className="mt-2 text-[9px] text-slate-400 italic">
                        * Excluye {consolidado.facturasSeparadoExcluidas.length} cierre(s) de separado ({formatCOP(consolidado.totalSeparadosFacturadosExcluidos)}) para sumar solo abonos reales.
                      </div>
                    )}
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">💵</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-rose-500 mb-2 block">IVA Recaudado</span>
                    <div className="text-3xl text-rose-600 tracking-tighter truncate">
                      {loadingConsolidado && !tieneFiltroProductoActivo
                        ? "Calculando..."
                        : formatCOP(tieneFiltroProductoActivo ? (data.general.total_iva || 0) : consolidado.ivaVentasDirectas)}
                    </div>
                    <div className="mt-4 flex items-center gap-2">
                      <span className="px-2 py-1 bg-rose-50 text-rose-600 rounded-lg text-[10px] uppercase italic">Impuestos Indirectos</span>
                    </div>
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">🏦</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border-2 border-indigo-100 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-slate-500 mb-2 block">Ventas Netas (Sin IVA)</span>
                    <div className="text-3xl text-slate-900 tracking-tighter truncate font-medium">
                      {loadingConsolidado && !tieneFiltroProductoActivo
                        ? "Calculando..."
                        : formatCOP(
                          tieneFiltroProductoActivo
                            ? redondear2((Number(data.general.total_ingresos) || 0) - (Number(data.general.total_iva) || 0))
                            : consolidado.ventasNetasSinIva
                        )}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-[9px] uppercase tracking-wider">
                        {tieneFiltroProductoActivo ? "Ventas Filtradas − IVA" : "Ventas Directas + Abonos − IVA"}
                      </span>
                    </div>
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">💰</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-emerald-500 mb-2 block">Utilidad Neta</span>
                    <div className="text-3xl text-emerald-600 tracking-tighter truncate">{formatCOP(data.general.total_utilidad_global || 0)}</div>
                    <div className="mt-4 flex items-center gap-2">
                      <span className="px-2 py-1 bg-emerald-50 text-emerald-600 rounded-lg text-[10px] uppercase italic">
                        Margen: {data.general.total_ingresos > 0 ? ((data.general.total_utilidad_global / data.general.total_ingresos) * 100).toFixed(1) : 0}%
                      </span>
                    </div>
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">📈</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-sky-500 mb-2 block">Transacciones</span>
                    <div className="text-3xl text-sky-600 tracking-tighter truncate">
                      {tieneFiltroProductoActivo
                        ? data.general.total_ventas
                        : consolidado.facturasDirectas.length + consolidado.cantidadAbonosPositivos}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-400 italic">
                      {tieneFiltroProductoActivo
                        ? "Tickets emitidos con éxito"
                        : `${consolidado.facturasDirectas.length} ventas directas + ${consolidado.cantidadAbonosPositivos} abonos`}
                    </div>
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">🧾</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                  <div className="relative z-10">
                    <span className="text-[10px] uppercase tracking-[0.3em] text-amber-500 mb-2 block">Ticket Promedio</span>
                    <div className="text-3xl text-amber-600 tracking-tighter truncate">
                      {formatCOP(
                        tieneFiltroProductoActivo
                          ? (data.general.total_ventas > 0 ? (data.general.total_ingresos / data.general.total_ventas) : 0)
                          : (consolidado.facturasDirectas.length > 0 ? (consolidado.ventasDirectasBrutas / consolidado.facturasDirectas.length) : 0)
                      )}
                    </div>
                    <div className="mt-4 flex items-center gap-2 text-xs text-slate-400 italic">
                      Gasto medio por venta directa
                    </div>
                  </div>
                  <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">⚖️</div>
                </div>

              </div>

              {/* NUEVO PANEL: SUMATORIA TOTAL POR MÉTODO DE PAGO (VENTAS + ABONOS) */}
              <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6">
                  <div className="space-y-1">
                    <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                      <span className="w-2.5 h-8 bg-indigo-600 rounded-full"></span> Sumatoria Total por Método de Pago
                    </h3>
                    <p className="text-slate-400 text-xs font-medium uppercase tracking-widest ml-5">
                      Consolidado automático de Ventas Directas + Abonos de Separados (los pagos mixtos se distribuyen en Efectivo y Transferencia).
                    </p>
                  </div>
                  <button
                    onClick={handleExportCuadreGeneralExcel}
                    disabled={loadingConsolidado || exportandoCuadre}
                    className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-medium text-[11px] uppercase tracking-widest hover:bg-slate-900 transition-all shadow-xl shadow-indigo-100 flex items-center gap-3 italic active:scale-95 disabled:opacity-50"
                  >
                    <span>📥</span> {exportandoCuadre ? "Generando..." : "Exportar Cuadre General (.xlsx)"}
                  </button>
                </div>

                {tieneFiltroProductoActivo && (
                  <div className="px-4 py-3 bg-amber-50 border border-amber-100 rounded-2xl text-[11px] text-amber-700">
                    ℹ️ El consolidado de <strong>Métodos de Pago y Cuadre de Caja</strong> refleja el dinero real del periodo y cajero seleccionados (los filtros de categoría/servicio aplican a las tablas y gráficas de productos).
                  </div>
                )}

                {loadingConsolidado ? (
                  <div className="py-12 flex items-center justify-center gap-3 text-slate-400 text-xs uppercase tracking-widest">
                    <div className="w-5 h-5 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                    Consolidando métodos de pago...
                  </div>
                ) : (
                  <>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${consolidado.metodosPago.credito.total > 0 ? "xl:grid-cols-6" : "xl:grid-cols-5"} gap-4`}>
                      {[
                        { key: "efectivo", label: "Efectivo", emoji: "💵", color: "emerald", data: consolidado.metodosPago.efectivo },
                        { key: "transferencia", label: "Transferencia", emoji: "📲", color: "indigo", data: consolidado.metodosPago.transferencia },
                        { key: "tarjeta", label: "Tarjeta", emoji: "💳", color: "sky", data: consolidado.metodosPago.tarjeta },
                        { key: "addi", label: "Addi", emoji: "🟣", color: "purple", data: consolidado.metodosPago.addi },
                        { key: "sistecredito", label: "Sistecrédito", emoji: "🔵", color: "blue", data: consolidado.metodosPago.sistecredito },
                        ...(consolidado.metodosPago.credito.total > 0
                          ? [{ key: "credito", label: "Crédito / CxC", emoji: "📝", color: "amber", data: consolidado.metodosPago.credito }]
                          : []),
                      ].map((m) => (
                        <div key={m.key} className="p-5 rounded-3xl bg-slate-50/70 border border-slate-100 hover:bg-white hover:shadow-md transition-all flex flex-col justify-between">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{m.label}</span>
                            <span className="text-lg">{m.emoji}</span>
                          </div>
                          <div className="text-2xl font-medium text-slate-900 tracking-tighter mb-3">
                            {formatCOP(m.data.total)}
                          </div>
                          <div className="space-y-1 pt-2 border-t border-slate-200/70 text-[10px]">
                            <div className="flex justify-between text-slate-500">
                              <span>Ventas:</span>
                              <span className="font-medium text-slate-700">{formatCOP(m.data.ventas)}</span>
                            </div>
                            <div className="flex justify-between text-slate-500">
                              <span>Abonos Sep.:</span>
                              <span className={`font-medium ${m.data.abonos < 0 ? "text-rose-600" : "text-purple-600"}`}>{formatCOP(m.data.abonos)}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-4 border-t border-slate-100">
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="px-4 py-2 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100 font-medium">
                          💵 Total Efectivo: {formatCOP(consolidado.metodosPago.efectivo.total)}
                        </span>
                        <span className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-2xl border border-indigo-100 font-medium">
                          🏦 Total Digital / Bancos: {formatCOP(consolidado.totalDigitalBancos)}
                        </span>
                        {consolidado.mixtoDetalle.count > 0 && (
                          <span className="px-4 py-2 bg-slate-100 text-slate-600 rounded-2xl border border-slate-200 text-[11px]">
                            🔀 Incluye {consolidado.mixtoDetalle.count} pago(s) Mixto(s) por {formatCOP(consolidado.mixtoDetalle.total)} (Efe: {formatCOP(consolidado.mixtoDetalle.efectivo)} | Dig: {formatCOP(consolidado.mixtoDetalle.transferencia)})
                          </span>
                        )}
                      </div>
                      <div className="px-5 py-2.5 bg-slate-900 text-white rounded-2xl text-sm font-medium tracking-tight self-start lg:self-auto">
                        Total Recaudado: {formatCOP(consolidado.totalIngresosReales)}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* NUEVO PANEL: ENTRADAS, SALIDAS DE DINERO Y CUADRE EXACTO EN CAJA */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">

                {/* Izquierda: Detalle de Entradas y Salidas Manuales */}
                <div className="xl:col-span-7 bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500 flex flex-col">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-slate-100">
                    <div className="space-y-1">
                      <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                        <span className="w-2.5 h-8 bg-rose-500 rounded-full"></span> Entradas y Salidas de Dinero
                      </h3>
                      <p className="text-slate-400 text-xs font-medium uppercase tracking-widest ml-5">
                        Movimientos manuales de efectivo registrados en caja durante el periodo.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <span className="px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-xl text-[10px] font-bold uppercase">
                        + {formatCOP(consolidado.totalEntradasManuales)}
                      </span>
                      <span className="px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-100 rounded-xl text-[10px] font-bold uppercase">
                        − {formatCOP(consolidado.totalSalidasManuales)}
                      </span>
                    </div>
                  </div>

                  {loadingConsolidado ? (
                    <div className="py-16 text-center text-slate-400 text-xs uppercase tracking-widest">Cargando movimientos de caja...</div>
                  ) : consolidado.entradasManuales.length === 0 && consolidado.salidasManuales.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-16 text-center text-slate-400 bg-slate-50/50 rounded-3xl border border-dashed border-slate-200">
                      <span className="text-3xl mb-2">📭</span>
                      <p className="text-xs uppercase tracking-widest font-medium">Sin entradas ni salidas manuales en este rango.</p>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-x-auto max-h-[380px] overflow-y-auto custom-scrollbar">
                      <table className="w-full text-left min-w-[500px]">
                        <thead>
                          <tr className="text-[10px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                            <th className="pb-3 pl-3">Tipo</th>
                            <th className="pb-3">Fecha / Hora</th>
                            <th className="pb-3">Cajero</th>
                            <th className="pb-3">Descripción / Motivo</th>
                            <th className="pb-3 text-right pr-3">Monto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {[...consolidado.entradasManuales, ...consolidado.salidasManuales]
                            .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
                            .map((m: any) => (
                              <tr key={`${m.sesion_id}-${m.id}`} className="hover:bg-slate-50/70 transition-colors">
                                <td className="py-3.5 pl-3">
                                  <span className={`px-2.5 py-1 rounded-lg text-[9px] font-bold uppercase ${m.tipo === "Ingreso" ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-rose-50 text-rose-700 border border-rose-100"}`}>
                                    {m.tipo === "Ingreso" ? "📥 Entrada" : "📤 Salida"}
                                  </span>
                                </td>
                                <td className="py-3.5 text-xs text-slate-500 whitespace-nowrap">
                                  {m.fecha ? new Date(m.fecha).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" }) : "—"}
                                </td>
                                <td className="py-3.5 text-xs text-slate-600 uppercase">{m.username || "General"}</td>
                                <td className="py-3.5 text-xs text-slate-800 font-medium">{m.descripcion}</td>
                                <td className={`py-3.5 text-right pr-3 text-sm font-medium whitespace-nowrap ${m.tipo === "Ingreso" ? "text-emerald-600" : "text-rose-600"}`}>
                                  {m.tipo === "Ingreso" ? "+" : "-"}{formatCOP(Math.abs(Number(m.monto) || 0))}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Derecha: Cuadre Exacto de Caja */}
                <div className="xl:col-span-5 bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500 flex flex-col justify-between">
                  <div>
                    <div className="mb-6 pb-5 border-b border-slate-100">
                      <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                        <span className="w-2.5 h-8 bg-emerald-500 rounded-full"></span> Resumen Exacto en Caja
                      </h3>
                      <p className="text-slate-400 text-xs font-medium uppercase tracking-widest ml-5 mt-1">
                        Dinero físico esperado en caja + cuentas digitales.
                      </p>
                    </div>

                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-slate-500">
                          (+) Base Inicial de Caja <span className="text-[10px] text-slate-400">({consolidado.cantidadTurnosCaja} turno{consolidado.cantidadTurnosCaja === 1 ? "" : "s"})</span>
                        </span>
                        <span className="font-medium text-slate-900">{formatCOP(consolidado.baseCajaTotal)}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-slate-500">(+) Efectivo Ventas Directas</span>
                        <span className="font-medium text-emerald-700">+{formatCOP(consolidado.metodosPago.efectivo.ventas)}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-slate-500">(+) Efectivo Abonos Separados</span>
                        <span className="font-medium text-purple-700">+{formatCOP(consolidado.efectivoAbonosPositivos)}</span>
                      </div>
                      {consolidado.devolucionesEfectivo > 0 && (
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                          <span className="text-rose-500">(-) Devoluciones Separados (Efectivo)</span>
                          <span className="font-medium text-rose-600">-{formatCOP(consolidado.devolucionesEfectivo)}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-slate-500">(+) Entradas Manuales de Dinero</span>
                        <span className="font-medium text-emerald-600">+{formatCOP(consolidado.totalEntradasManuales)}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-slate-500">(-) Salidas / Gastos de Dinero</span>
                        <span className="font-medium text-rose-600">-{formatCOP(consolidado.totalSalidasManuales)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 space-y-3">
                    <div className="p-5 bg-slate-950 text-white rounded-3xl flex items-center justify-between shadow-lg">
                      <div>
                        <span className="text-[9px] uppercase tracking-[0.25em] text-emerald-400 block mb-1">Total Exacto en Caja (Efectivo Físico)</span>
                        <span className="text-3xl font-medium tracking-tighter">{formatCOP(consolidado.totalEnCajaFisica)}</span>
                      </div>
                      <span className="text-4xl opacity-80">💰</span>
                    </div>

                    <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-center justify-between text-xs">
                      <span className="text-indigo-700 font-medium uppercase tracking-wider">(+) Bancos / Plataformas Digitales</span>
                      <span className="text-base font-bold text-indigo-800">{formatCOP(consolidado.totalDigitalBancos)}</span>
                    </div>

                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between">
                      <span className="text-[11px] text-emerald-800 font-bold uppercase tracking-wider">🏦 Gran Total Consolidado (Caja + Digital)</span>
                      <span className="text-xl font-bold text-emerald-700 tracking-tighter">{formatCOP(consolidado.totalGeneralConsolidado)}</span>
                    </div>
                  </div>
                </div>

              </div>

              {/* Section Removed - Moved to AI Predictions */}

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-12">
                {/* Chart Section */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500">
                  <div className="flex items-center justify-between mb-8">
                    <h3 className="text-xl text-slate-900 tracking-tight flex items-center gap-2">
                      <span className="w-2 h-6 bg-emerald-500 rounded-full"></span> Rendimiento por Categoría
                    </h3>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 tracking-widest bg-slate-50 px-4 py-2 rounded-full uppercase border border-slate-100">Ventas en Volúmen COP</div>
                  </div>
                  <div className="h-[400px] w-full">
                    {data.ingresosCategorias.length === 0 ? (
                      <div className="flex items-center justify-center h-full text-slate-400 font-normal italic">
                        Sin ventas registradas bajo estos filtros.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={data.ingresosCategorias.map((c: any) => ({
                            categoria: c.categoria,
                            recaudado: Number(c.total_recaudado) || 0,
                            utilidad: Number(c.total_utilidad) || 0
                          })).filter((c: any) => c.recaudado > 0)}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis
                            dataKey="categoria"
                            tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
                            tickLine={false}
                            axisLine={false}
                            dy={10}
                          />
                          <YAxis
                            tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`}
                            tick={{ fill: '#cbd5e1', fontSize: 11, fontWeight: 600 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <RechartsTooltip
                            cursor={{ fill: '#f8fafc' }}
                            content={({ active, payload }: any) => {
                              if (active && payload && payload.length) {
                                const dataPoint = payload[0].payload;
                                return (
                                  <div className="bg-white p-5 shadow-2xl rounded-3xl border border-slate-100 min-w-[220px]">
                                    <p className="text-[10px] font-medium text-slate-400 uppercase tracking-widest mb-3 border-b border-slate-50 pb-2">{dataPoint.categoria}</p>
                                    <div className="space-y-3">
                                      <div>
                                        <span className="text-[9px] font-medium text-slate-400 uppercase block">Venta Bruta</span>
                                        <p className="text-slate-900 font-medium text-lg">{formatCOP(dataPoint.recaudado)}</p>
                                      </div>
                                      <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-100">
                                        <span className="text-[9px] font-medium text-emerald-600 uppercase block">Utilidad Real (Ganancia)</span>
                                        <p className="text-emerald-700 font-medium text-lg">{formatCOP(dataPoint.utilidad)}</p>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar dataKey="recaudado" radius={[12, 12, 0, 0]} barSize={50}>
                            {data.ingresosCategorias.map((entry: any, index: number) => (
                              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* Top Products Card */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-col hover:shadow-xl transition-shadow duration-500">
                  <div className="flex items-center justify-between mb-8">
                    <div className="space-y-1">
                      <h3 className="text-2xl text-indigo-600 tracking-tight flex items-center gap-3">
                        <span className="w-2.5 h-8 bg-indigo-600 rounded-full"></span> Top Best Sellers
                      </h3>
                      <p className="text-slate-400 text-sm font-medium ml-5">Análisis de productos con mayor frecuencia de salida.</p>
                    </div>
                    <span className="text-[11px] uppercase tracking-[0.2em] text-indigo-600 bg-indigo-50 px-4 py-2 rounded-2xl border border-indigo-100 shadow-sm shadow-indigo-100/20">Top 5 Estrellas</span>
                  </div>

                  <div className="flex-1 overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left min-w-[600px]">
                      <thead>
                        <tr className="text-[11px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                          <th className="pb-4 pl-4">Producto Estrella</th>
                          <th className="pb-4 text-center">Frecuencia</th>
                          <th className="pb-4 text-right pr-4">Nivel</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {data.topProductos.length === 0 ? (
                          <tr><td colSpan={3} className="py-24 text-center font-normal text-slate-300 italic uppercase text-xs tracking-widest">Sin registro de movimientos.</td></tr>
                        ) : (
                          data.topProductos.map((p: any, i: number) => (
                            <tr key={i} className="group hover:bg-slate-50/80 transition-all duration-300">
                              <td className="py-4 pl-4">
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 bg-slate-50 rounded-2xl flex items-center justify-center text-xl shadow-inner border border-slate-100 group-hover:bg-indigo-50 group-hover:border-indigo-100 transition-colors duration-500">📦</div>
                                  <div className="flex flex-col text-left">
                                    <span className="text-base text-slate-900 group-hover:text-indigo-600 transition-colors tracking-tight uppercase leading-tight font-normal">{p.nombre}</span>
                                    <span className="text-[10px] text-slate-400 uppercase tracking-[0.3em] font-mono mt-1">{p.categoria || "S / CAT"}</span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-4 text-center">
                                <div className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-700 rounded-2xl tracking-tighter border border-indigo-100/50">
                                  <span className="text-lg font-medium">{p.total_vendido}</span>
                                  <span className="text-[10px] opacity-60 font-medium">UNIDADES</span>
                                </div>
                              </td>
                              <td className="py-4 text-right pr-4">
                                <div className="flex flex-col items-end">
                                  <div className="px-3 py-1 bg-slate-900 text-white rounded-xl text-[10px] tracking-widest uppercase shadow-lg shadow-slate-200 group-hover:bg-indigo-900 transition-colors font-medium italic">Rank {i + 1}</div>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="space-y-12">

                {/* Cajero Ranking Card Mejorado */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-col h-full hover:shadow-xl transition-shadow duration-500">
                  <div className="flex items-center justify-between mb-8">
                    <div className="space-y-1">
                      <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                        <span className="w-2.5 h-8 bg-amber-500 rounded-full"></span> Rendimiento de Personal
                      </h3>
                      <p className="text-slate-400 text-sm font-medium ml-5">Productividad y ventas por cada cajero.</p>
                    </div>
                    <span className="text-[11px] uppercase tracking-[0.2em] text-amber-600 bg-amber-50 px-4 py-2 rounded-2xl border border-amber-100/50 shadow-sm shadow-amber-100/20">Clasificación de Ventas</span>
                  </div>

                  <div className="flex-1 overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left min-w-[600px]">
                      <thead>
                        <tr className="text-[11px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                          <th className="pb-4 pl-4">Cajero / Asesor</th>
                          <th className="pb-4 text-center">Tickets</th>
                          <th className="pb-4 text-center">Ticket Promedio</th>
                          <th className="pb-4 text-center">Utilidad Generada</th>
                          <th className="pb-4 text-right pr-4">Total Recaudado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {data.rendimientoCajeros.length === 0 ? (
                          <tr><td colSpan={5} className="py-24 text-center font-normal text-slate-300 italic uppercase text-xs tracking-widest">Sin datos suficientes para proyectar.</td></tr>
                        ) : (
                          data.rendimientoCajeros.map((c: any, i: number) => (
                            <tr key={i} className="group hover:bg-slate-50/80 transition-all duration-300">
                              <td className="py-4 pl-4">
                                <div className="flex items-center gap-4">
                                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-lg shadow-md transition-transform group-hover:scale-110 duration-500 ${i === 0 ? 'bg-gradient-to-br from-amber-100 to-amber-200 text-amber-700 ring-2 ring-amber-50' :
                                    i === 1 ? 'bg-gradient-to-br from-slate-100 to-slate-200 text-slate-700 ring-2 ring-slate-50' :
                                      'bg-gradient-to-br from-orange-50 to-orange-100 text-orange-700 ring-2 ring-orange-50'
                                    }`}>
                                    {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
                                  </div>
                                  <div className="flex flex-col">
                                    <span className="text-base text-slate-900 group-hover:text-indigo-600 transition-colors uppercase tracking-tight font-normal">{c.nombre || "Asesor General"}</span>
                                    <span className="text-[10px] text-slate-400 uppercase tracking-widest">Auditoría de Venta</span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-4 text-center">
                                <div className="inline-flex flex-col items-center">
                                  <span className="text-lg text-slate-900 tracking-tighter leading-none font-medium">{c.cantidad_facturas}</span>
                                  <span className="text-[9px] text-slate-400 uppercase mt-1 tracking-tighter">Tickets</span>
                                </div>
                              </td>
                              <td className="py-4 text-center">
                                <div className="inline-flex flex-col items-center">
                                  <span className="text-base text-indigo-600 tracking-tighter leading-none font-normal">
                                    {formatCOP(c.cantidad_facturas > 0 ? (c.dinero_recaudado / c.cantidad_facturas) : 0)}
                                  </span>
                                  <span className="text-[9px] text-indigo-400 uppercase mt-1 tracking-tighter">Promedio</span>
                                </div>
                              </td>
                              <td className="py-4 text-center">
                                <div className="inline-block px-4 py-2 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100/50">
                                  <span className="text-base tracking-tighter italic font-medium">{formatCOP(c.total_utilidad || 0)}</span>
                                </div>
                              </td>
                              <td className="py-4 text-right pr-4">
                                <div className="text-xl text-slate-900 tracking-tighter font-medium">{formatCOP(c.dinero_recaudado)}</div>
                                <div className="flex flex-wrap gap-2 justify-end mt-2 max-w-[280px]">
                                  <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-xl">
                                    <span className="text-[8px] text-slate-400 uppercase tracking-widest">Efe:</span>
                                    <span className="text-[10px] text-slate-700 font-normal">{formatCOP(c.dinero_efectivo)}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-xl">
                                    <span className="text-[8px] text-slate-400 uppercase tracking-widest">Trans:</span>
                                    <span className="text-[10px] text-slate-700 font-normal">{formatCOP(c.dinero_transferencia)}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-xl">
                                    <span className="text-[8px] text-slate-400 uppercase tracking-widest">Tarj:</span>
                                    <span className="text-[10px] text-slate-700 font-normal">{formatCOP(c.dinero_tarjeta)}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-xl">
                                    <span className="text-[8px] text-slate-400 uppercase tracking-widest">Addi:</span>
                                    <span className="text-[10px] text-slate-700 font-normal">{formatCOP(c.dinero_addi)}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-xl">
                                    <span className="text-[8px] text-slate-400 uppercase tracking-widest">Sistecredito:</span>
                                    <span className="text-[10px] text-slate-700 font-normal">{formatCOP(c.dinero_sistecredito)}</span>
                                  </div>
                                  <div className="flex flex-col items-end gap-0.5 px-2 py-1 bg-indigo-50 border border-indigo-100 rounded-xl w-full">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[8px] text-indigo-400 uppercase tracking-widest">Mixto:</span>
                                      <span className="text-[10px] text-indigo-700 font-normal">{formatCOP(c.dinero_mixto_efectivo + c.dinero_mixto_transferencia)}</span>
                                    </div>
                                    <span className="text-[7.5px] text-indigo-400 uppercase tracking-tighter">
                                      (Efe: {formatCOP(c.dinero_mixto_efectivo)} | Dig: {formatCOP(c.dinero_mixto_transferencia)})
                                    </span>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* DETALLE DE PRODUCTOS VENDIDOS CON PAGINACIÓN */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-xl overflow-hidden animate-in zoom-in duration-500">
                  <div className="flex flex-col md:flex-row items-center justify-between mb-8 gap-4">
                    <div className="space-y-1">
                      <h3 className="text-2xl text-slate-950 font-medium tracking-tighter flex items-center gap-3 uppercase italic">
                        <span className="w-3 h-8 bg-indigo-600 rounded-full"></span> Detalle de Ventas por Producto
                      </h3>
                      <p className="text-slate-400 text-xs font-normal uppercase tracking-widest ml-6">Auditoría completa de movimientos de inventario ({totalItems} registros).</p>
                    </div>
                    <button
                      onClick={handleExportVentasExcel}
                      className="px-6 py-3 bg-emerald-600 text-white rounded-2xl font-medium text-[11px] uppercase tracking-widest hover:bg-slate-900 transition-all shadow-xl shadow-emerald-100 flex items-center gap-3 italic active:scale-95"
                    >
                      <span>📊</span> Descargar Reporte Ventas (.xlsx)
                    </button>
                  </div>

                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left min-w-[800px]">
                      <thead>
                        <tr className="text-[10px] text-slate-400 uppercase tracking-[0.3em] border-b border-slate-100 font-medium italic">
                          <th className="pb-4 pl-4">Fecha / Hora</th>
                          <th className="pb-4">Producto</th>
                          <th className="pb-4">Cliente</th>
                          <th className="pb-4">Documento</th>
                          <th className="pb-4">Cajero</th>
                          <th className="pb-4 text-center">Cantidad</th>
                          <th className="pb-4 text-center">Comisión</th>
                          <th className="pb-4 text-right pr-4">Venta Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {paginatedProducts.length === 0 ? (
                          <tr><td colSpan={7} className="py-20 text-center text-slate-300 font-medium uppercase italic tracking-widest">Sin movimientos registrados.</td></tr>
                        ) : (
                          paginatedProducts.map((p: any, i: number) => (
                            <tr key={i} className="hover:bg-slate-50/50 transition-colors">
                              <td className="py-4 pl-4">
                                <div className="flex flex-col">
                                  <span className="text-xs text-slate-700 font-normal">{new Date(p.fecha).toLocaleDateString()}</span>
                                  <span className="text-[9px] text-slate-400 uppercase font-medium italic">{new Date(p.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                              </td>
                              <td className="py-4">
                                <div className="flex flex-col">
                                  <span className="text-sm text-slate-900 font-normal uppercase tracking-tight leading-none">{p.producto}</span>
                                  <span className="text-[10px] text-indigo-500 font-medium uppercase tracking-widest mt-1 italic">{p.categoria}</span>
                                </div>
                              </td>
                              <td className="py-4">
                                <div className="flex flex-col">
                                  <span className={`text-xs font-normal uppercase ${p.cliente_id === 1 ? 'text-slate-300 italic' : 'text-slate-700'}`}>
                                    {p.cliente_id === 1 ? "Fca. General" : (p.cliente || "Consumidor")}
                                  </span>
                                </div>
                              </td>
                              <td className="py-4">
                                {p.tipo_factura === 'ELECTRONICA' ? (
                                  <div className="flex flex-col">
                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-violet-100 text-violet-700 uppercase tracking-wider w-max">Electrónica</span>
                                    <span className="text-[9px] text-slate-400 font-medium mt-1 uppercase tracking-wider">{p.prefijo || 'FE'}-{p.consecutivo}</span>
                                  </div>
                                ) : (
                                  <div className="flex flex-col">
                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-blue-100 text-blue-700 uppercase tracking-wider w-max">POS</span>
                                    <span className="text-[9px] text-slate-400 font-medium mt-1 uppercase tracking-wider">#{p.factura_id}</span>
                                  </div>
                                )}
                              </td>
                              <td className="py-4">
                                <span className="text-xs text-slate-500 font-normal uppercase italic">{p.cajero}</span>
                              </td>
                              <td className="py-4 text-center">
                                <span className="px-3 py-1 bg-slate-100 text-slate-900 rounded-lg text-sm font-medium italic">{p.cantidad}</span>
                              </td>
                              <td className="py-4 text-center">
                                <span className="px-3 py-1 bg-amber-50 text-amber-700 rounded-lg text-[10px] font-bold italic border border-amber-100">{formatCOP(p.comision || 0)}</span>
                              </td>
                              <td className="py-4 text-right pr-4">
                                <div className="flex flex-col items-end">
                                  <span className="text-sm text-slate-950 font-medium tracking-tighter">{formatCOP(p.subtotal)}</span>
                                  <span className="text-[9px] text-emerald-600 font-medium italic uppercase">UT: {formatCOP(p.utilidad)}</span>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Controls */}
                  {totalPages > 1 && (
                    <div className="mt-8 flex items-center justify-between bg-slate-50 p-4 rounded-3xl border border-slate-100 no-print">
                      <button
                        disabled={currentPage === 1}
                        onClick={() => fetchDetailedReport(currentPage - 1)}
                        className="px-6 py-3 bg-white border border-slate-200 text-slate-400 rounded-2xl font-medium text-[10px] uppercase tracking-widest hover:text-indigo-600 hover:shadow-xl transition-all disabled:opacity-30 disabled:hover:shadow-none italic active:scale-95"
                      >
                        ← Anterior
                      </button>
                      <div className="text-[10px] font-medium text-slate-900 uppercase tracking-[0.4em] italic bg-white px-8 py-3 rounded-full border border-slate-100 shadow-sm shadow-slate-200/50">
                        Página {currentPage} de {totalPages}
                      </div>
                      <button
                        disabled={currentPage === totalPages}
                        onClick={() => fetchDetailedReport(currentPage + 1)}
                        className="px-6 py-3 bg-white border border-slate-200 text-slate-400 rounded-2xl font-medium text-[10px] uppercase tracking-widest hover:text-indigo-600 hover:shadow-xl transition-all disabled:opacity-30 disabled:hover:shadow-none italic active:scale-95"
                      >
                        Siguiente →
                      </button>
                    </div>
                  )}
                </div>

              </div>
            </div>
          )}

          {/* PANEL DE ABONOS DE SEPARADOS */}
          <div className="mt-16 space-y-12">
            <div className="flex flex-col md:flex-row items-center justify-between mb-8 gap-4 border-t border-slate-200 pt-16">
              <div className="space-y-1">
                <h3 className="text-3xl text-slate-900 tracking-tight flex items-center gap-3">
                  <span className="w-2.5 h-8 bg-purple-500 rounded-full"></span> Abonos de Separados
                </h3>
                <p className="text-slate-400 text-sm font-medium ml-5">Recaudación independiente por concepto de abonos a productos separados.</p>
              </div>
            </div>

            {loadingAbonos ? (
              <div className="flex flex-col items-center justify-center min-h-[200px] gap-4">
                <div className="w-8 h-8 border-4 border-purple-100 border-t-purple-600 rounded-full animate-spin"></div>
                <p className="text-slate-400 font-medium uppercase tracking-[0.2em] text-xs">Cargando abonos...</p>
              </div>
            ) : abonosData ? (
              <>
                {/* Resumen de Abonos */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                    <div className="relative z-10">
                      <span className="text-[10px] uppercase tracking-[0.3em] text-purple-500 mb-2 block">Total Abonos Recaudados</span>
                      <div className="text-4xl text-purple-600 tracking-tighter truncate">{formatCOP(resumenAbonosPeriodo.total_abonos || 0)}</div>
                    </div>
                    <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">💳</div>
                  </div>

                  <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500 group relative overflow-hidden">
                    <div className="relative z-10">
                      <span className="text-[10px] uppercase tracking-[0.3em] text-slate-400 mb-2 block">Cantidad de Abonos</span>
                      <div className="text-4xl text-slate-900 tracking-tighter truncate">{resumenAbonosPeriodo.cantidad_abonos || 0}</div>
                    </div>
                    <div className="absolute -right-4 -bottom-4 text-8xl opacity-[0.03] group-hover:opacity-[0.08] transition-opacity duration-700 select-none">📦</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-3 gap-12">
                  {/* Abonos por Cajero */}
                  <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-col hover:shadow-xl transition-shadow duration-500">
                    <div className="flex items-center justify-between mb-8">
                      <div className="space-y-1">
                        <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                          <span className="w-2.5 h-8 bg-fuchsia-500 rounded-full"></span> Abonos por Cajero
                        </h3>
                      </div>
                    </div>

                    <div className="flex-1 overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left min-w-[400px]">
                        <thead>
                          <tr className="text-[11px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                            <th className="pb-4 pl-4">Cajero / Asesor</th>
                            <th className="pb-4 text-center">Abonos Realizados</th>
                            <th className="pb-4 text-right pr-4">Total Recaudado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {resumenAbonosPeriodo.abonosPorCajero && resumenAbonosPeriodo.abonosPorCajero.length > 0 ? (
                            resumenAbonosPeriodo.abonosPorCajero.map((c: any, i: number) => (
                              <tr key={i} className="group hover:bg-slate-50/80 transition-all duration-300">
                                <td className="py-4 pl-4">
                                  <div className="flex items-center gap-4">
                                    <div className="flex flex-col">
                                      <span className="text-base text-slate-900 uppercase tracking-tight font-normal">{c.nombre}</span>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-4 text-center">
                                  <span className="text-lg text-slate-900 font-medium">{c.cantidad_abonos}</span>
                                </td>
                                <td className="py-4 text-right pr-4">
                                  <span className="text-xl text-purple-600 font-medium">{formatCOP(c.dinero_recaudado)}</span>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr><td colSpan={3} className="py-12 text-center text-slate-300 italic text-xs tracking-widest">Sin abonos registrados.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Abonos por Categoría */}
                  <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-col hover:shadow-xl transition-shadow duration-500">
                    <div className="flex items-center justify-between mb-8">
                      <div className="space-y-1">
                        <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                          <span className="w-2.5 h-8 bg-amber-500 rounded-full"></span> Abonos por Categoría
                        </h3>
                      </div>
                    </div>

                    <div className="flex-1 overflow-x-auto custom-scrollbar">
                      <table className="w-full text-left min-w-[300px]">
                        <thead>
                          <tr className="text-[11px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                            <th className="pb-4 pl-4">Categoría</th>
                            <th className="pb-4 text-right pr-4">Recaudado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {resumenAbonosPeriodo.abonosPorCategoria && resumenAbonosPeriodo.abonosPorCategoria.length > 0 ? (
                            resumenAbonosPeriodo.abonosPorCategoria.map((c: any, i: number) => (
                              <tr key={i} className="group hover:bg-slate-50/80 transition-all duration-300">
                                <td className="py-4 pl-4">
                                  <span className="text-base text-slate-900 uppercase tracking-tight font-normal">{c.categoria}</span>
                                </td>
                                <td className="py-4 text-right pr-4">
                                  <span className="text-xl text-amber-600 font-medium">{formatCOP(c.total)}</span>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr><td colSpan={2} className="py-12 text-center text-slate-300 italic text-xs tracking-widest">Sin categorías registradas.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Detalle de Abonos */}
                  <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-col hover:shadow-xl transition-shadow duration-500">
                    <div className="flex items-center justify-between mb-8">
                      <div className="space-y-1">
                        <h3 className="text-2xl text-slate-900 tracking-tight flex items-center gap-3">
                          <span className="w-2.5 h-8 bg-sky-500 rounded-full"></span> Detalle de Abonos
                        </h3>
                      </div>
                    </div>

                    <div className="flex-1 overflow-x-auto custom-scrollbar max-h-[400px] overflow-y-auto">
                      <table className="w-full text-left min-w-[500px]">
                        <thead>
                          <tr className="text-[11px] text-slate-400 uppercase tracking-[0.2em] border-b border-slate-100">
                            <th className="pb-4 pl-4">Fecha</th>
                            <th className="pb-4">Separado</th>
                            <th className="pb-4">Cliente</th>
                            <th className="pb-4 text-right pr-4">Valor / Método</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {resumenAbonosPeriodo.detalleAbonos && resumenAbonosPeriodo.detalleAbonos.length > 0 ? (
                            resumenAbonosPeriodo.detalleAbonos.map((a: any, i: number) => (
                              <tr key={a.id ?? i} className="hover:bg-slate-50/50 transition-colors">
                                <td className="py-4 pl-4">
                                  <span className="text-xs text-slate-700">
                                    {a.fecha_pago ? obtenerFechaLocalYMD(a.fecha_pago).split("-").reverse().join("/") : "—"}
                                  </span>
                                </td>
                                <td className="py-4">
                                  <span className="text-xs text-slate-900 font-medium">SEP-{a.separado_id}</span>
                                </td>
                                <td className="py-4">
                                  <span className="text-xs text-slate-700">{a.cliente_id === 1 ? 'Mostrador' : (a.cliente || 'General')}</span>
                                </td>
                                <td className="py-4 text-right pr-4">
                                  <div className="flex flex-col items-end">
                                    <span className="text-sm font-medium text-slate-900">{formatCOP(a.monto)}</span>
                                    <span className="text-[9px] text-slate-400 uppercase tracking-widest">{a.metodo_pago}</span>
                                  </div>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr><td colSpan={4} className="py-12 text-center text-slate-300 italic text-xs tracking-widest">Sin detalles registrados.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>

        </>
      )}

      {activeTab === "caja" && (
        <div className="space-y-6 animate-in fade-in duration-500 pb-20">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-8 rounded-[40px] shadow-sm border border-slate-200">
            <div>
              <h2 className="text-3xl font-medium text-slate-900 tracking-tighter uppercase italic">Control de Caja</h2>
              <p className="text-slate-500 text-sm font-medium uppercase tracking-widest mt-1">Historial ejecutivo de aperturas y cierres</p>
            </div>

            <div className="flex flex-wrap gap-3 no-print">
              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Cajero</label>
                <select
                  value={filtrosCaja.usuarioId}
                  onChange={(e) => setFiltrosCaja({ ...filtrosCaja, usuarioId: e.target.value })}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner uppercase"
                >
                  <option value="">TODOS</option>
                  {cajeros.filter(c => c.usuario_id).map(c => (
                    <option key={c.usuario_id} value={c.usuario_id}>{c.username || c.nombre}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Estado</label>
                <select
                  value={filtrosCaja.estado}
                  onChange={(e) => setFiltrosCaja({ ...filtrosCaja, estado: e.target.value })}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner"
                >
                  <option value="">TODOS</option>
                  <option value="Abierta">ABIERTA</option>
                  <option value="Cerrada">CERRADA</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Desde</label>
                <input
                  type="date"
                  value={filtrosCaja.desde}
                  onChange={(e) => setFiltrosCaja({ ...filtrosCaja, desde: e.target.value })}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Hasta</label>
                <input
                  type="date"
                  value={filtrosCaja.hasta}
                  onChange={(e) => setFiltrosCaja({ ...filtrosCaja, hasta: e.target.value })}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner"
                />
              </div>

              <button
                onClick={handleExportCajaExcel}
                className="self-end px-6 py-3 bg-emerald-600 text-white rounded-2xl font-medium text-[11px] uppercase tracking-widest hover:bg-slate-900 transition-all shadow-xl shadow-emerald-100 flex items-center gap-3 active:scale-95 italic no-print"
              >
                <span>📥</span> Exportar Caja (.xlsx)
              </button>
            </div>
          </div>

          {loadingCaja ? (
            <div className="flex flex-col items-center justify-center py-32 gap-4">
              <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-[10px] font-medium uppercase tracking-[0.3em] text-slate-400">Recuperando registros históricos...</p>
            </div>
          ) : (
            <div className="bg-white rounded-[40px] shadow-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/50 border-b border-slate-100 italic">
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest">Cajero</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest">Apertura / Cierre</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">Efectivo (+Base)</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">App / Digital</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">Ingresos (+)</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">Salidas (-)</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">Reportado</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-right">Diferencia</th>
                      <th className="px-6 py-5 text-[10px] font-medium text-slate-400 uppercase tracking-widest text-center">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {reportesCaja.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-8 py-32 text-center text-slate-300 font-normal uppercase italic text-xs tracking-widest">No se encontraron registros de caja en este periodo.</td>
                      </tr>
                    ) : (
                      Object.entries(reportesCaja.reduce((acc: any, curr: any) => {
                        const user = curr.username || 'General';
                        if (!acc[user]) acc[user] = { sessions: [], totals: { efectivo: 0, base: 0, digital: 0, ingresos: 0, salidas: 0, reportado: 0, diferencia: 0 } };
                        acc[user].sessions.push(curr);
                        acc[user].totals.efectivo += parseFloat(curr.total_efectivo || 0);
                        acc[user].totals.base += parseFloat(curr.base_caja || 0);
                        acc[user].totals.digital += parseFloat(curr.total_transferencia || 0);
                        acc[user].totals.ingresos += parseFloat(curr.total_ingresos || 0);
                        acc[user].totals.salidas += parseFloat(curr.total_salidas || 0);
                        acc[user].totals.reportado += parseFloat(curr.dinero_reportado || 0);
                        acc[user].totals.diferencia += parseFloat(curr.diferencia || 0);
                        return acc;
                      }, {})).map(([username, group]: [string, any]) => (
                        <React.Fragment key={username}>
                          {/* User Header Row */}
                          <tr className="bg-slate-100/50">
                            <td colSpan={9} className="px-6 py-3">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">Cajero:</span>
                                  <span className="text-sm font-black text-slate-900 uppercase italic">{username}</span>
                                  <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-lg text-[8px] font-bold uppercase ml-2">{group.sessions.length} Turnos</span>
                                </div>
                                <div className="flex items-center gap-6">
                                  <div className="flex flex-col items-end">
                                    <span className="text-[8px] text-slate-400 uppercase font-bold">Total Recaudado (Ef + Base)</span>
                                    <span className="text-xs font-black text-indigo-600">{formatCOP(group.totals.efectivo + group.totals.base)}</span>
                                  </div>
                                  <div className="flex flex-col items-end">
                                    <span className="text-[8px] text-slate-400 uppercase font-bold">Total Diferencia</span>
                                    <span className={`text-xs font-black ${group.totals.diferencia < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{formatCOP(group.totals.diferencia)}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>

                          {/* Sessions for this user */}
                          {group.sessions.map((r: any) => (
                            <React.Fragment key={r.id}>
                              <tr
                                onClick={() => toggleDetails(r.id)}
                                className="hover:bg-slate-50/30 transition-all duration-300 group cursor-pointer"
                              >
                                <td className="px-6 py-5">
                                  <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 font-medium text-[10px] shadow-sm group-hover:scale-110 transition-transform">
                                      #{r.id}
                                    </div>
                                    <div className="flex flex-col">
                                      <span className="text-[11px] font-medium text-slate-600 uppercase tracking-tight italic">Sesión de Caja</span>
                                      <span className="text-[8px] text-slate-400 uppercase font-normal tracking-widest">Audit ID</span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-5">
                                  <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-2">
                                      <span className="text-[9px] font-medium text-emerald-600 uppercase">A</span>
                                      <span className="text-[11px] font-medium text-slate-900 uppercase tracking-tighter">{new Date(r.fecha_apertura).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                                    </div>
                                    {r.fecha_cierre && (
                                      <div className="flex items-center gap-2">
                                        <span className="text-[9px] font-medium text-rose-600 uppercase">C</span>
                                        <span className="text-[11px] font-medium text-slate-900 uppercase tracking-tighter">{new Date(r.fecha_cierre).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-5 text-right">
                                  <div className="flex flex-col">
                                    <span className="text-xs font-medium text-slate-900">{formatCOP(r.total_efectivo || 0)}</span>
                                    <span className="text-[10px] text-indigo-600 font-medium uppercase mt-1 block">Base: {formatCOP(r.base_caja)}</span>
                                  </div>
                                </td>
                                <td className="px-6 py-5 text-right">
                                  <span className="text-xs font-medium text-amber-600 bg-amber-50 px-2 py-1 rounded-lg border border-amber-100">{formatCOP(r.total_transferencia || 0)}</span>
                                </td>
                                <td className="px-6 py-5 text-right">
                                  <span className="text-xs font-medium text-emerald-600">+{formatCOP(r.total_ingresos || 0)}</span>
                                </td>
                                <td className="px-6 py-5 text-right">
                                  <span className="text-xs font-medium text-rose-600">-{formatCOP(r.total_salidas || 0)}</span>
                                </td>
                                <td className="px-6 py-5 text-sm font-medium text-slate-900 text-right tracking-tight">
                                  {formatCOP(r.dinero_reportado)}
                                </td>
                                <td className="px-6 py-5 text-right">
                                  <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl font-medium text-[10px] italic ${r.diferencia < 0 ? 'bg-rose-50 text-rose-600 border border-rose-100' : r.diferencia > 0 ? 'bg-amber-50 text-amber-600 border border-amber-100' : 'bg-emerald-50 text-emerald-600 border border-emerald-100'}`}>
                                    {formatCOP(r.diferencia)}
                                  </div>
                                </td>
                                <td className="px-6 py-5 text-center">
                                  <div className="flex items-center justify-center gap-2">
                                    <span className={`px-3 py-1.5 rounded-xl text-[8px] font-medium uppercase tracking-widest border ${r.estado === 'Abierta' ? 'bg-indigo-50 text-indigo-600 border-indigo-100 shadow-sm' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
                                      {r.estado} {expandedCajaRow === r.id ? '▲' : '▼'}
                                    </span>
                                    {r.estado === 'Cerrada' && (
                                      <button
                                        onClick={(e) => handleImprimirCaja(r, e)}
                                        className="text-lg hover:scale-110 transition-transform active:scale-95 bg-white shadow-sm border border-slate-200 rounded-lg p-1.5 hover:border-indigo-200 hover:bg-indigo-50"
                                        title="Re-imprimir Ticket de Cierre"
                                      >
                                        🖨️
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {expandedCajaRow === r.id && (
                                <tr className="bg-slate-50/50">
                                  <td colSpan={9} className="px-10 py-6">
                                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden animate-in slide-in-from-top duration-300">
                                      <div className="bg-slate-900 px-6 py-3 flex justify-between items-center">
                                        <h4 className="text-[10px] font-medium text-white uppercase tracking-widest">Movimientos de Caja Manuales</h4>
                                        <span className="text-[9px] text-slate-400 font-normal uppercase italic">Detalle Auditado</span>
                                      </div>

                                      {loadingMovs ? (
                                        <div className="p-10 text-center"><div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto"></div></div>
                                      ) : movimientosDetalle.length === 0 ? (
                                        <div className="p-10 text-center text-xs text-slate-400 font-normal uppercase italic tracking-widest">No se registraron movimientos manuales en este turno.</div>
                                      ) : (
                                        <div className="overflow-x-auto">
                                          <table className="w-full text-left">
                                            <thead>
                                              <tr className="text-[9px] text-slate-400 uppercase tracking-widest border-b border-slate-100">
                                                <th className="px-6 py-4">Tipo</th>
                                                <th className="px-6 py-4">Descripción / Motivo</th>
                                                <th className="px-6 py-4">Hora</th>
                                                <th className="px-6 py-4 text-right">Monto</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-50">
                                              {movimientosDetalle.map((m: any) => (
                                                <tr key={m.id}>
                                                  <td className="px-6 py-4">
                                                    <span className={`px-2 py-1 rounded-lg text-[8px] font-medium uppercase ${m.tipo === 'Ingreso' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                                                      {m.tipo === 'Ingreso' ? '📥 Entra' : '📤 Sale'}
                                                    </span>
                                                  </td>
                                                  <td className="px-6 py-4 text-[11px] font-medium text-slate-600">{m.descripcion}</td>
                                                  <td className="px-6 py-4 text-[10px] text-slate-400 font-normal uppercase">{new Date(m.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}</td>
                                                  <td className={`px-6 py-4 text-xs font-medium text-right ${m.tipo === 'Ingreso' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                    {m.tipo === 'Ingreso' ? '+' : '-'}{formatCOP(m.monto)}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          ))}
                        </React.Fragment>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "financiero" && (
        <div className="space-y-6 animate-in fade-in duration-500 pb-20">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-white p-8 rounded-[40px] shadow-sm border border-slate-200">
            <div>
              <h2 className="text-3xl font-medium text-slate-900 tracking-tighter uppercase italic">Panel Financiero</h2>
              <p className="text-slate-500 text-sm font-medium uppercase tracking-widest mt-1">Centro de mando y salud económica de la empresa</p>
            </div>

            <div className="flex flex-wrap items-end gap-3 no-print">
              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Desde</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[9px] font-normal text-slate-400 uppercase tracking-widest ml-1">Hasta</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-6 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-medium focus:bg-white outline-none transition-all shadow-inner"
                />
              </div>

              <button onClick={() => fetchFinanciero()} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-medium text-[11px] uppercase tracking-widest hover:bg-slate-900 transition-all flex items-center gap-2 italic active:scale-95 shadow-xl shadow-indigo-100">
                🔄 Actualizar
              </button>
            </div>
          </div>

          {loadingFinanciero || !dataFinanciera ? (
            <div className="flex flex-col items-center justify-center py-32 gap-4">
              <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-[10px] font-medium uppercase tracking-[0.3em] text-slate-400">Calculando balance financiero...</p>
            </div>
          ) : (
            <div className="space-y-12">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-emerald-500 mb-2 block">Caja Actual</span>
                  <div className="text-3xl text-emerald-600 tracking-tighter truncate">{formatCOP(dataFinanciera.cajaActual)}</div>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="px-2 py-1 bg-emerald-50 text-emerald-600 rounded-lg text-[10px] uppercase italic">Disponible Líquido</span>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-indigo-500 mb-2 block">Ventas del Día</span>
                  <div className="text-3xl text-indigo-600 tracking-tighter truncate">{formatCOP(dataFinanciera.ventasDia)}</div>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="px-2 py-1 bg-indigo-50 text-indigo-600 rounded-lg text-[10px] uppercase italic">Facturado Hoy</span>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-amber-500 mb-2 block">Cuentas por Cobrar (CxC)</span>
                  <div className="text-3xl text-amber-600 tracking-tighter truncate">{formatCOP(dataFinanciera.cxc.total)}</div>
                  <div className="mt-4 flex flex-col gap-1">
                    <span className="text-[10px] text-rose-500 font-medium bg-rose-50 px-2 py-1 rounded-lg w-fit">Vencidas: {formatCOP(dataFinanciera.cxc.vencidas)}</span>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-rose-500 mb-2 block">Cuentas por Pagar (CxP)</span>
                  <div className="text-3xl text-rose-600 tracking-tighter truncate">{formatCOP(dataFinanciera.cxp.total)}</div>
                  <div className="mt-4 flex flex-col gap-1">
                    <span className="text-[10px] text-rose-500 font-medium bg-rose-50 px-2 py-1 rounded-lg w-fit">Vencidas: {formatCOP(dataFinanciera.cxp.vencidas)}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-teal-500 mb-2 block">Total Compras (Rango Seleccionado)</span>
                  <div className="text-3xl text-teal-600 tracking-tighter truncate">{formatCOP(dataFinanciera.comprasRango)}</div>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="px-2 py-1 bg-teal-50 text-teal-600 rounded-lg text-[10px] uppercase italic">Gastos en Mercancía</span>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-500">
                  <span className="text-[10px] uppercase tracking-[0.3em] text-fuchsia-500 mb-2 block">Total Pagos a Empleados (Rango Seleccionado)</span>
                  <div className="text-3xl text-fuchsia-600 tracking-tighter truncate">{formatCOP(dataFinanciera.pagosEmpleadosRango)}</div>
                  <div className="mt-4 flex items-center gap-2">
                    <span className="px-2 py-1 bg-fuchsia-50 text-fuchsia-600 rounded-lg text-[10px] uppercase italic">Nómina y Comisiones</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500 relative overflow-hidden flex flex-col justify-center">
                  <div className="relative z-10">
                    <span className="text-[12px] uppercase tracking-[0.3em] text-slate-500 mb-2 block">Balance General Parcial</span>
                    <div className="text-5xl text-slate-900 tracking-tighter font-medium">
                      {formatCOP(dataFinanciera.cajaActual + dataFinanciera.cxc.total - dataFinanciera.cxp.total - dataFinanciera.salidasManuales)}
                    </div>
                    <div className="mt-4 text-xs text-slate-400 italic">
                      Fórmula: (Caja + CxC) - (CxP + Salidas/Gastos)
                    </div>
                  </div>
                  <div className="absolute right-8 top-1/2 -translate-y-1/2 text-8xl opacity-[0.03] select-none">⚖️</div>
                </div>

                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500 relative overflow-hidden flex flex-col justify-center">
                  <div className="relative z-10">
                    <span className="text-[12px] uppercase tracking-[0.3em] text-slate-500 mb-2 block">Entradas y Salidas Manuales <span className="text-[9px] text-slate-400 italic normal-case">(Rango Seleccionado)</span></span>
                    <div className="flex flex-col gap-3 mt-4">
                      <div className="flex justify-between items-center bg-emerald-50 px-4 py-3 rounded-2xl border border-emerald-100">
                        <span className="text-[10px] text-emerald-600 font-medium uppercase tracking-widest">Ingresos (+)</span>
                        <span className="text-lg text-emerald-700 font-bold">{formatCOP(dataFinanciera.entradasManuales)}</span>
                      </div>
                      <div className="flex justify-between items-center bg-rose-50 px-4 py-3 rounded-2xl border border-rose-100">
                        <span className="text-[10px] text-rose-600 font-medium uppercase tracking-widest">Gastos / Salidas (-)</span>
                        <span className="text-lg text-rose-700 font-bold">{formatCOP(dataFinanciera.salidasManuales)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Chart for summary would be ideally an evolution chart, but without historical data array, we represent total values as summary. */}
              <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm hover:shadow-xl transition-shadow duration-500">
                <div className="flex items-center justify-between mb-8">
                  <h3 className="text-xl text-slate-900 tracking-tight flex items-center gap-2">
                    <span className="w-2 h-6 bg-indigo-500 rounded-full"></span> Resumen de Valores Contables
                  </h3>
                </div>
                <div className="h-[300px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={[
                        { name: 'Caja Actual', valor: dataFinanciera.cajaActual, fill: '#10b981' },
                        { name: 'Cx Cobrar', valor: dataFinanciera.cxc.total, fill: '#f59e0b' },
                        { name: 'Cx Pagar', valor: dataFinanciera.cxp.total, fill: '#ef4444' },
                        { name: 'Gastos', valor: dataFinanciera.salidasManuales, fill: '#6366f1' }
                      ]}
                      layout="vertical"
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis type="number" tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" tick={{ fill: '#475569', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} width={100} />
                      <RechartsTooltip
                        cursor={{ fill: '#f8fafc' }}
                        formatter={(value: any) => [formatCOP(value), "Total"]}
                      />
                      <Bar dataKey="valor" radius={[0, 12, 12, 0]} barSize={30}>
                        {
                          [
                            { name: 'Caja Actual', valor: dataFinanciera.cajaActual, fill: '#10b981' },
                            { name: 'Cx Cobrar', valor: dataFinanciera.cxc.total, fill: '#f59e0b' },
                            { name: 'Cx Pagar', valor: dataFinanciera.cxp.total, fill: '#ef4444' },
                            { name: 'Gastos', valor: dataFinanciera.salidasManuales, fill: '#6366f1' }
                          ].map((entry: any, index: number) => (
                            <Cell key={`cell-${index}`} fill={entry.fill} />
                          ))
                        }
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {(dataFinanciera.cxc.vencidas > 0 || dataFinanciera.cxp.vencidas > 0) && (
                <div className="bg-rose-50 p-6 rounded-[32px] border border-rose-100 flex items-center gap-4 animate-in slide-in-from-bottom-4 shadow-sm">
                  <div className="text-3xl bg-white w-12 h-12 rounded-full flex items-center justify-center shadow-sm">⚠️</div>
                  <div>
                    <h4 className="text-rose-800 font-bold uppercase tracking-widest text-[11px] mb-1">Alertas Financieras Críticas</h4>
                    <p className="text-rose-600 text-sm">
                      {dataFinanciera.cxc.vencidas > 0 && <span>Existen <strong>{formatCOP(dataFinanciera.cxc.vencidas)}</strong> en cuentas por cobrar vencidas. </span>}
                      {dataFinanciera.cxp.vencidas > 0 && <span>Tienes deudas por <strong>{formatCOP(dataFinanciera.cxp.vencidas)}</strong> con plazos límite superados.</span>}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Hidden Print Container */}
      <div className="hidden">
        {cierreDataPrint && (
          <PrintReceipt
            ref={printCajaRef}
            empresa={empresaData}
            isCierreCaja={true}
            cierreData={cierreDataPrint}
            items={[]}
            total={0}
            numero={0}
            fecha={new Date().toISOString()}
            cliente=""
          />
        )}
      </div>
    </div>
  );
}


export default Reportes;
