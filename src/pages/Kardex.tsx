import React, { useState, useEffect } from "react";
import API from "../api/api";
import { formatDateTime, formatCOP } from "../utils/format";
import * as XLSX from "xlsx";

function Kardex() {
  const [activeTab, setActiveTab] = useState<"kardex" | "consulta">("kardex");

  const [kardex, setKardex] = useState<any[]>([]);
  const [productos, setProductos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [tipo, setTipo] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<any | null>(null);

  // Pagination states
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [exportingKardex, setExportingKardex] = useState(false);

  // ─── Estados: Módulo Aparte de Consulta por Producto (Ref / Nombre) ────────
  const [consultaQuery, setConsultaQuery] = useState("");
  const [consultaResultados, setConsultaResultados] = useState<any[]>([]);
  const [buscandoProducto, setBuscandoProducto] = useState(false);
  const [mostrarSugerencias, setMostrarSugerencias] = useState(false);
  const [productoConsultado, setProductoConsultado] = useState<any | null>(null);
  const [auditoriaProducto, setAuditoriaProducto] = useState<any | null>(null);
  const [loadingAuditoria, setLoadingAuditoria] = useState(false);
  const [errorAuditoria, setErrorAuditoria] = useState<string | null>(null);
  const [consultaStartDate, setConsultaStartDate] = useState("");
  const [consultaEndDate, setConsultaEndDate] = useState("");

  // Buscar productos en servidor por referencia o nombre
  useEffect(() => {
    const q = consultaQuery.trim();
    if (!q) {
      setConsultaResultados([]);
      setBuscandoProducto(false);
      return;
    }
    let cancelado = false;
    setBuscandoProducto(true);
    const timer = setTimeout(async () => {
      try {
        const res = await API.get(`/productos?search=${encodeURIComponent(q)}&limit=30`);
        if (cancelado) return;
        const arr = Array.isArray(res.data) ? res.data : (res.data?.data || []);
        setConsultaResultados(arr);
      } catch (err) {
        if (!cancelado) setConsultaResultados([]);
      } finally {
        if (!cancelado) setBuscandoProducto(false);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [consultaQuery]);

  // Cargar auditoría completa del producto seleccionado
  useEffect(() => {
    if (!productoConsultado?.id) {
      setAuditoriaProducto(null);
      return;
    }
    let cancelado = false;
    setLoadingAuditoria(true);
    setErrorAuditoria(null);

    const params = new URLSearchParams();
    if (consultaStartDate) params.append("startDate", consultaStartDate);
    if (consultaEndDate) params.append("endDate", consultaEndDate);

    API.get(`/kardex/auditoria-producto/${productoConsultado.id}?${params.toString()}`)
      .then((res) => {
        if (!cancelado) setAuditoriaProducto(res.data);
      })
      .catch((err) => {
        if (!cancelado) {
          setErrorAuditoria(err.response?.data?.error || "No se pudo consultar la información del producto.");
          setAuditoriaProducto(null);
        }
      })
      .finally(() => {
        if (!cancelado) setLoadingAuditoria(false);
      });

    return () => {
      cancelado = true;
    };
  }, [productoConsultado, consultaStartDate, consultaEndDate]);

  const seleccionarProductoConsulta = (prod: any) => {
    setProductoConsultado(prod);
    setConsultaQuery(`${prod.nombre}${prod.referencia ? ` (${prod.referencia})` : ""}`);
    setMostrarSugerencias(false);
  };

  const handleConsultaKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = consultaQuery.trim();
    if (!q) return;

    // 1. Intentar coincidencia exacta por referencia en resultados locales
    const exactLocal = consultaResultados.find(
      (p: any) => p.referencia && String(p.referencia).trim().toLowerCase() === q.toLowerCase()
    );
    if (exactLocal) {
      seleccionarProductoConsulta(exactLocal);
      return;
    }
    if (consultaResultados.length > 0) {
      seleccionarProductoConsulta(consultaResultados[0]);
      return;
    }

    // 2. Búsqueda directa en servidor (útil con lector de código de barras)
    try {
      const res = await API.get(`/productos?search=${encodeURIComponent(q)}&limit=10`);
      const arr = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      if (arr.length > 0) {
        const exact = arr.find(
          (p: any) => p.referencia && String(p.referencia).trim().toLowerCase() === q.toLowerCase()
        );
        seleccionarProductoConsulta(exact || arr[0]);
      } else {
        setErrorAuditoria(`No se encontró ningún producto con referencia o nombre "${q}".`);
      }
    } catch {
      setErrorAuditoria("Error al buscar el producto.");
    }
  };

  const handleExportarAuditoriaProducto = () => {
    if (!auditoriaProducto) return;
    const { producto, resumen, resumen_precios, resumen_vendedores, ventas } = auditoriaProducto;
    const filas: any[][] = [];

    filas.push(["AUDITORÍA DE PRODUCTO — EXISTENCIAS, VENTAS, PRECIOS Y VENDEDORES"]);
    filas.push(["Producto", producto.nombre, "Referencia", producto.referencia || "S/R", "Categoría", producto.categoria]);
    filas.push(["Rango Consultado", consultaStartDate || consultaEndDate ? `${consultaStartDate || "Inicio"} al ${consultaEndDate || "Hoy"}` : "Todo el Histórico"]);
    filas.push([]);

    filas.push(["1. RESUMEN DE EXISTENCIAS Y VENTAS"]);
    filas.push(["Concepto", "Valor"]);
    filas.push(["Total Existentes (Quedan + Vendidos + Apartados)", resumen.total_existencia_historica]);
    filas.push(["Entradas Registradas en Kardex", resumen.total_ingresado_kardex]);
    filas.push(["Cantidad Vendida", resumen.total_vendido]);
    filas.push(["Apartados en Separados Pendientes", resumen.apartados_pendientes]);
    filas.push(["Cantidades que Quedan (Stock Actual)", resumen.stock_actual]);
    filas.push(["Precio Catálogo Actual ($)", producto.precio_venta]);
    filas.push(["Precio Mínimo Vendido ($)", resumen.precio_minimo ?? 0]);
    filas.push(["Precio Máximo Vendido ($)", resumen.precio_maximo ?? 0]);
    filas.push(["Total Recaudado en Ventas ($)", resumen.total_recaudado]);
    filas.push([]);

    filas.push(["2. RESUMEN POR PRECIO DE VENTA"]);
    filas.push(["Precio Unitario ($)", "Unidades Vendidas", "Operaciones", "Total Recaudado ($)"]);
    (resumen_precios || []).forEach((rp: any) => {
      filas.push([rp.precio_unitario, rp.cantidad, rp.operaciones, rp.subtotal]);
    });
    filas.push([]);

    filas.push(["3. RESUMEN POR VENDEDOR"]);
    filas.push(["Vendedor", "Unidades Vendidas", "Operaciones", "Total Recaudado ($)"]);
    (resumen_vendedores || []).forEach((rv: any) => {
      filas.push([rv.vendedor, rv.cantidad, rv.operaciones, rv.subtotal]);
    });
    filas.push([]);

    filas.push(["4. DETALLE DE VENTAS DEL PRODUCTO"]);
    filas.push(["Fecha / Hora", "Documento", "Tipo", "Vendedor", "Cliente", "Método Pago", "Cantidad", "Precio Unitario ($)", "Subtotal ($)"]);
    (ventas || []).forEach((v: any) => {
      const doc = v.tipo_factura === "ELECTRONICA" ? `${v.prefijo || "FE"}-${v.consecutivo}` : `#${v.factura_id}`;
      filas.push([
        v.fecha ? new Date(v.fecha).toLocaleString("es-CO", { timeZone: "America/Bogota" }) : "",
        doc,
        v.tipo_factura || "POS",
        v.vendedor || "",
        v.cliente || "",
        v.metodo_pago || "",
        Number(v.cantidad) || 0,
        Number(v.precio_unitario) || 0,
        Number(v.subtotal) || 0,
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws["!cols"] = [
      { wch: 44 }, { wch: 24 }, { wch: 16 }, { wch: 26 }, { wch: 26 }, { wch: 16 }, { wch: 12 }, { wch: 18 }, { wch: 18 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Auditoria Producto");
    const safeRef = (producto.referencia || producto.nombre || "producto").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
    XLSX.writeFile(wb, `Auditoria_Producto_${safeRef}.xlsx`);
  };

  useEffect(() => {
    // Fetch products dropdown with limit=1000 so it has a complete list
    API.get("/productos?limit=1000").then(res => {
      const dataArr = Array.isArray(res.data) ? res.data : (res.data.data || []);
      setProductos(dataArr);
    }).catch(console.error);
  }, []);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 450);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // Reset page when any filter changes
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, startDate, endDate, tipo, selectedProduct]);

  // Fetch paginated Kardex
  useEffect(() => {
    fetchKardex(page, debouncedSearch);
  }, [page, debouncedSearch, startDate, endDate, tipo, selectedProduct]);

  const fetchKardex = (p: number = page, search: string = debouncedSearch) => {
    setLoading(true);
    const params: any = {
      page: p,
      limit: 50
    };
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;
    if (tipo) params.tipo = tipo;
    if (selectedProduct?.id) params.productoId = selectedProduct?.id;
    if (search) params.search = search;

    API.get("/kardex", { params })
      .then(res => {
        setKardex(Array.isArray(res.data.data) ? res.data.data : []);
        setTotalPages(res.data.last_page || 1);
        setTotalRecords(res.data.total || 0);
        setPage(res.data.page || 1);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  };

  const getTipoEstilo = (tipo: string) => {
    switch (tipo) {
      case 'ENTRADA': return 'bg-emerald-50 text-emerald-600 border-emerald-100';
      case 'SALIDA': return 'bg-rose-50 text-rose-600 border-rose-100';
      case 'SERVICIO': return 'bg-sky-50 text-sky-600 border-sky-100';
      case 'AJUSTE': return 'bg-amber-50 text-amber-600 border-amber-100';
      case 'ELIMINACIÓN': return 'bg-slate-100 text-slate-600 border-slate-200';
      default: return 'bg-slate-50 text-slate-500 border-slate-100';
    }
  };

  const handleProductSelect = (id: string) => {
    if (!id) {
      setSelectedProduct(null);
      return;
    }
    const prod = productos.find(p => p.id.toString() === id);
    setSelectedProduct(prod);
  };

  const handleDescargarKardex = async () => {
    if (exportingKardex) return;
    setExportingKardex(true);
    try {
      const filtroTexto = (searchTerm || debouncedSearch || "").trim();
      const baseParams: any = { limit: 500 };
      if (startDate) baseParams.startDate = startDate;
      if (endDate) baseParams.endDate = endDate;
      if (tipo) baseParams.tipo = tipo;
      if (selectedProduct?.id) baseParams.productoId = selectedProduct.id;
      if (filtroTexto) baseParams.search = filtroTexto;

      let todosRegistros: any[] = [];
      let paginaActual = 1;
      let ultimaPagina = 1;

      do {
        const res = await API.get("/kardex", {
          params: { ...baseParams, page: paginaActual },
        });
        const lote = Array.isArray(res.data?.data) ? res.data.data : [];
        ultimaPagina = Number(res.data?.last_page) || 1;
        todosRegistros = [...todosRegistros, ...lote];
        paginaActual += 1;
      } while (paginaActual <= ultimaPagina && paginaActual <= 200);

      if (todosRegistros.length === 0) {
        alert("No hay movimientos de Kardex para descargar con los filtros seleccionados.");
        return;
      }

      let totalEntradas = 0;
      let totalSalidas = 0;
      let totalOtros = 0;

      const filasMovimientos = todosRegistros.map((k: any) => {
        const tipoMov = String(k.tipo_movimiento || "").toUpperCase();
        const cantAntes = Number(k.cantidad_antes) || 0;
        const cantMod = Number(k.cantidad_modificada) || 0;
        const cantDespues = Number(k.cantidad_despues) || 0;

        let impacto = cantMod;
        if (tipoMov === "SALIDA" || tipoMov === "ELIMINACIÓN") {
          impacto = -Math.abs(cantMod);
          totalSalidas += Math.abs(cantMod);
        } else if (tipoMov === "AJUSTE") {
          impacto = cantDespues - cantAntes;
          totalOtros += 1;
        } else if (tipoMov.startsWith("ENTRADA") || tipoMov === "SERVICIO") {
          impacto = Math.abs(cantMod);
          totalEntradas += Math.abs(cantMod);
        } else {
          totalOtros += 1;
        }

        const fechaTexto = k.fecha ? formatDateTime(k.fecha) : "";

        return [
          fechaTexto,
          k.codigo_barras || "N/A",
          String(k.producto_nombre || "").toUpperCase(),
          tipoMov,
          cantAntes,
          impacto,
          cantDespues,
          k.motivo || "Operación Manual",
          k.referencia || "",
          k.usuario_nombre || "SISTEMA",
        ];
      });

      const fechaGeneracion = new Date().toLocaleString("es-CO", { timeZone: "America/Bogota" });
      const rangoTexto =
        startDate || endDate
          ? `${startDate || "Inicio"} al ${endDate || "Hoy"}`
          : "Todo el Histórico";

      const filas: any[][] = [
        ["LIBRO KARDEX DE INVENTARIO"],
        [
          "Periodo",
          rangoTexto,
          "Producto",
          selectedProduct ? selectedProduct.nombre.toUpperCase() : "TODOS",
          "Tipo Movimiento",
          tipo || "TODOS",
          "Búsqueda",
          filtroTexto || "NINGUNA",
          "Generado",
          fechaGeneracion,
        ],
        [
          "Total Movimientos",
          todosRegistros.length,
          "Unidades Entradas (+)",
          totalEntradas,
          "Unidades Salidas (-)",
          totalSalidas,
          "Ajustes / Otros Mov.",
          totalOtros,
        ],
        [],
        [
          "Fecha y Hora",
          "SKU / Código",
          "Producto",
          "Operación",
          "Stock Antes",
          "Impacto (+/-)",
          "Stock Resultado",
          "Motivo / Auditoría",
          "Referencia Doc.",
          "Usuario",
        ],
        ...filasMovimientos,
      ];

      const ws = XLSX.utils.aoa_to_sheet(filas);
      ws["!cols"] = [
        { wch: 22 }, // Fecha y Hora
        { wch: 18 }, // SKU / Código
        { wch: 38 }, // Producto
        { wch: 18 }, // Operación
        { wch: 13 }, // Stock Antes
        { wch: 14 }, // Impacto
        { wch: 16 }, // Stock Resultado
        { wch: 36 }, // Motivo
        { wch: 20 }, // Referencia Doc.
        { wch: 20 }, // Usuario
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Libro Kardex");

      const hoy = new Date().toISOString().slice(0, 10);
      const sufijoRango =
        startDate && endDate
          ? `${startDate}_a_${endDate}`
          : startDate || endDate || hoy;
      const sufijoProd = selectedProduct
        ? `_${String(selectedProduct.referencia || selectedProduct.nombre || "")
          .replace(/[^a-zA-Z0-9_-]/g, "_")
          .slice(0, 24)}`
        : "";

      XLSX.writeFile(wb, `KARDEX_INVENTARIO_${sufijoRango}${sufijoProd}.xlsx`);
    } catch (err) {
      console.error("Error descargando Kardex en Excel:", err);
      alert("Ocurrió un error al descargar el Kardex. Intenta nuevamente.");
    } finally {
      setExportingKardex(false);
    }
  };

  return (
    <div className="max-w-[1400px] mx-auto animate-in fade-in duration-700 pb-20">

      {/* Header & Description */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 pb-6 border-b border-slate-100">
        <div className="space-y-1">
          <h1 className="text-4xl tracking-tight text-slate-900 flex items-center gap-4">
            <span className="w-3 h-10 bg-indigo-500 rounded-full"></span>
            Kardex de Inventario
          </h1>
          <p className="text-slate-500 text-lg italic ml-7 text-indigo-600/60">Trazabilidad absoluta y auditoría de movimientos de stock.</p>
        </div>

        {activeTab === "kardex" && (
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleDescargarKardex}
              disabled={exportingKardex || loading}
              className="px-7 py-4 bg-emerald-600 text-white rounded-[24px] text-[11px] uppercase tracking-widest hover:bg-slate-900 transition-all shadow-xl shadow-emerald-100 flex items-center gap-3 active:scale-95 italic disabled:opacity-50 disabled:pointer-events-none"
            >
              <span>{exportingKardex ? "⏳" : "📥"}</span>
              {exportingKardex ? "Exportando Kardex..." : "Descargar Kardex (.xlsx)"}
            </button>

            {selectedProduct && (
              <div className="bg-indigo-50 text-indigo-700 border border-indigo-100 px-6 py-4 rounded-[24px] shadow-sm flex items-center gap-6 animate-in slide-in-from-right-8 duration-500">
                <div className="text-center">
                  <p className="text-[9px] uppercase opacity-70 tracking-widest">Stock Crítico</p>
                  <p className="text-xl">{selectedProduct.cantidad}</p>
                </div>
                <div className="w-px h-8 bg-indigo-200"></div>
                <div>
                  <p className="text-[9px] uppercase opacity-70 tracking-widest">Producto Seleccionado</p>
                  <p className="text-sm uppercase truncate max-w-[200px]">{selectedProduct.nombre}</p>
                </div>
                <button
                  onClick={() => setSelectedProduct(null)}
                  className="bg-indigo-100 hover:bg-indigo-200 p-2 rounded-xl transition-all"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Tabs Selector: Libro Kardex vs Módulo Consulta por Producto */}
      <div className="flex flex-wrap gap-3 mb-8">
        <button
          onClick={() => setActiveTab("kardex")}
          className={`px-7 py-3.5 rounded-2xl text-xs font-medium uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === "kardex"
              ? "bg-indigo-600 text-white shadow-xl shadow-indigo-100"
              : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
        >
          <span>📋</span> Libro Kardex General
        </button>
        <button
          onClick={() => setActiveTab("consulta")}
          className={`px-7 py-3.5 rounded-2xl text-xs font-medium uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === "consulta"
              ? "bg-indigo-600 text-white shadow-xl shadow-indigo-100"
              : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
            }`}
        >
          <span>🔎</span> Consulta por Producto (Ventas y Stock)
        </button>
      </div>

      {activeTab === "kardex" && (
        <>

          {/* Advanced Filters Section */}
          <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-xl shadow-slate-100/50 mb-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-end relative overflow-hidden">

            <div className="space-y-1">
              <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Filtro Rápido (Nombre/SKU)</label>
              <div className="relative group">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 group-focus-within:scale-110 transition-transform">🔍</span>
                <input
                  type="text"
                  placeholder="Buscar en resultados..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full pl-12 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl text-xs text-slate-700 focus:bg-white focus:ring-4 focus:ring-indigo-50 outline-none transition-all"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] text-indigo-600 uppercase tracking-widest ml-1 bg-indigo-50 px-2 py-0.5 rounded-md w-fit mb-1">🔍 Auditoría por Producto Individual</label>
              <select
                value={selectedProduct?.id || ""}
                onChange={e => handleProductSelect(e.target.value)}
                className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-700 focus:bg-white focus:ring-4 focus:ring-indigo-100 outline-none appearance-none transition-all cursor-pointer"
              >
                <option value="">TODOS LOS PRODUCTOS</option>
                {(Array.isArray(productos) ? productos : []).map(p => (
                  <option key={p.id} value={p.id}>{p.nombre.toUpperCase()} {p.referencia ? `(${p.referencia})` : ''}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between ml-1">
                <label className="text-[10px] text-slate-400 uppercase tracking-widest">Intervalo Temporal</label>
                <button
                  onClick={() => {
                    const now = new Date();
                    const offset = now.getTimezoneOffset() * 60000;
                    const localISODate = new Date(now.getTime() - offset).toISOString().split('T')[0];
                    setStartDate(localISODate);
                    setEndDate(localISODate);
                  }}
                  className="text-[9px] text-indigo-600 hover:underline"
                >
                  HOY
                </button>
              </div>
              <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-2xl border border-slate-100">
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-transparent px-3 py-2 text-xs outline-none text-slate-700" />
                <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="bg-transparent px-3 py-2 text-xs outline-none text-slate-700" />
              </div>
            </div>

            <div className="flex gap-4">
              <div className="flex-1 space-y-1">
                <label className="text-[10px] text-slate-400 uppercase tracking-widest ml-1">Cat. Movimiento</label>
                <select
                  value={tipo}
                  onChange={e => setTipo(e.target.value)}
                  className="w-full px-6 py-4 bg-slate-50 border border-slate-100 rounded-2xl text-xs text-slate-700 focus:bg-white outline-none appearance-none cursor-pointer"
                >
                  <option value="">FILTRAR TIPO</option>
                  <option value="ENTRADA">📥 ENTRADA</option>
                  <option value="SALIDA">📤 SALIDA</option>
                  <option value="SERVICIO">🛠️ SERVICIO</option>
                  <option value="AJUSTE">⚙️ AJUSTE</option>
                  <option value="ELIMINACIÓN">🗑️ ELIMINACIÓN</option>
                </select>
              </div>
              <button
                onClick={() => fetchKardex()}
                className="p-4 bg-slate-100 text-slate-600 rounded-2xl text-xs hover:bg-slate-200 transition-all active:scale-95 shadow-sm"
                title="Actualizar Datos"
              >
                🔄
              </button>
            </div>
          </div>

          {/* Data Visualization Table */}
          <div className="bg-white rounded-[40px] border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-100">
                    <th className="py-3 px-8 text-[10px] text-slate-400 uppercase tracking-[0.25em]">Fecha Exacta</th>
                    <th className="py-3 px-4 text-[10px] text-slate-400 uppercase tracking-[0.25em]">Detalle Producto</th>
                    <th className="py-3 px-4 text-center text-[10px] text-slate-400 uppercase tracking-[0.25em]">Operación</th>
                    <th className="py-3 px-4 text-center text-[10px] text-slate-400 uppercase tracking-[0.25em]">Antes</th>
                    <th className="py-3 px-4 text-center text-[10px] text-slate-400 uppercase tracking-[0.25em]">Impacto</th>
                    <th className="py-3 px-4 text-center text-[10px] text-slate-400 uppercase tracking-[0.25em]">Resultado</th>
                    <th className="py-3 px-8 text-[10px] text-slate-400 uppercase tracking-[0.25em]">Doc / Auditoría</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-32 text-center">
                        <div className="inline-block w-12 h-12 border-4 border-indigo-50 border-t-indigo-600 rounded-full animate-spin"></div>
                        <p className="mt-6 text-slate-400 uppercase text-[10px] tracking-[0.2em] animate-pulse">Analizando Registros del Servidor...</p>
                      </td>
                    </tr>
                  ) : kardex.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-32 text-center text-slate-300 tracking-widest uppercase text-xs italic opacity-40">No se detectaron movimientos en el período.</td>
                    </tr>
                  ) : (
                    kardex.map((k, i) => (
                      <tr key={i} className="group hover:bg-slate-50/50 transition-all duration-300">
                        <td className="py-3 px-8 whitespace-nowrap">
                          <div className="flex flex-col">
                            <span className="text-sm text-slate-900 mb-0.5">{formatDateTime(k.fecha).split(' ')[0]}</span>
                            <span className="text-[11px] text-slate-400 uppercase font-mono">{formatDateTime(k.fecha).split(' ')[1]} {formatDateTime(k.fecha).split(' ')[2]}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col max-w-[200px]">
                            <span className="text-[12px] text-slate-800 uppercase leading-tight truncate">{k.producto_nombre}</span>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[9px] px-1.5 py-0.5 bg-slate-100 text-slate-400 rounded border border-slate-200 uppercase tracking-tighter">{k.codigo_barras || 'N/A'}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-4 py-2 rounded-xl text-[9px] uppercase tracking-widest border shadow-sm ${getTipoEstilo(k.tipo_movimiento)}`}>
                            {k.tipo_movimiento}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center text-xs text-slate-300 italic">
                          {k.cantidad_antes}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`text-xl tracking-tighter ${k.tipo_movimiento === 'ENTRADA' || k.tipo_movimiento === 'SERVICIO' ? 'text-emerald-600' :
                            k.tipo_movimiento === 'SALIDA' ? 'text-rose-600' : 'text-amber-600'
                            }`}>
                            {k.tipo_movimiento === 'SALIDA' ? '-' : '+'}{k.cantidad_modificada}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-block px-4 py-2 bg-slate-100 text-slate-800 rounded-xl text-[13px] shadow-sm">
                            {k.cantidad_despues}
                          </div>
                        </td>
                        <td className="py-3 px-8">
                          <div className="flex flex-col gap-1.5 min-w-[200px]">
                            <span className="text-[11px] text-slate-700 italic leading-tight group-hover:text-indigo-600 transition-colors">"{k.motivo || 'Operación Manual'}"</span>
                            <div className="flex flex-wrap gap-2 items-center">
                              {k.referencia && (
                                <span className="text-[9px] text-indigo-500 bg-indigo-50/50 px-2 py-0.5 rounded-lg">📄 REF: {k.referencia}</span>
                              )}
                              <span className="text-[9px] text-slate-400 uppercase flex items-center gap-1">
                                <span className="w-1 h-1 bg-slate-300 rounded-full"></span> {k.usuario_nombre || 'SISTEMA'}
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

            {/* Pagination Controls */}
            <div className="p-8 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1 || loading}
                  onClick={() => setPage(page - 1)}
                  className="px-6 py-3 rounded-2xl bg-white border border-slate-200 text-slate-600 text-[10px] uppercase tracking-widest shadow-sm hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all"
                >
                  Anterior
                </button>
                <button
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage(page + 1)}
                  className="px-6 py-3 rounded-2xl bg-white border border-slate-200 text-slate-600 text-[10px] uppercase tracking-widest shadow-sm hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all"
                >
                  Siguiente
                </button>
              </div>

              <div className="hidden sm:flex gap-1">
                {[...Array(totalPages)].map((_, i) => {
                  const pNum = i + 1;
                  // Mostrar solo algunas páginas si son muchas
                  if (totalPages > 10 && Math.abs(pNum - page) > 2 && pNum !== 1 && pNum !== totalPages) {
                    if (Math.abs(pNum - page) === 3) return <span key={pNum} className="px-2 self-center text-slate-300">...</span>;
                    return null;
                  }

                  return (
                    <button
                      key={pNum}
                      onClick={() => setPage(pNum)}
                      className={`w-10 h-10 rounded-xl text-[10px] transition-all ${page === pNum ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-200' : 'bg-white text-slate-400 border border-slate-200 hover:bg-slate-50'}`}
                    >
                      {pNum}
                    </button>
                  );
                })}
              </div>

              <div className="text-[10px] text-slate-400 uppercase tracking-widest">
                Mostrando página {page} de {totalPages} ({totalRecords} movimientos)
              </div>
            </div>
          </div>
        </>
      )}

      {/* ─── MÓDULO APARTE: CONSULTA DETALLADA POR PRODUCTO ─────────────────────── */}
      {activeTab === "consulta" && (
        <div className="space-y-8 animate-in fade-in duration-500">

          {/* Buscador por Referencia o Nombre + Filtro de Fechas */}
          <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-xl shadow-slate-100/50 grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-6 space-y-1 relative">
              <label className="text-[10px] text-indigo-600 uppercase tracking-widest ml-1 font-medium">
                🔎 Consultar Producto por Referencia o Nombre
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">🔍</span>
                <input
                  type="text"
                  placeholder="Escribe referencia, código de barras o nombre del producto y presiona Enter..."
                  value={consultaQuery}
                  onChange={(e) => {
                    setConsultaQuery(e.target.value);
                    setMostrarSugerencias(true);
                    setErrorAuditoria(null);
                  }}
                  onFocus={() => setMostrarSugerencias(true)}
                  onKeyDown={handleConsultaKeyDown}
                  className="w-full pl-12 pr-10 py-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-800 focus:bg-white focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50 outline-none transition-all"
                />
                {consultaQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setConsultaQuery("");
                      setProductoConsultado(null);
                      setAuditoriaProducto(null);
                      setConsultaResultados([]);
                      setErrorAuditoria(null);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-xl bg-slate-200/70 hover:bg-slate-300 text-slate-600 text-xs flex items-center justify-center"
                    title="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Lista de sugerencias */}
              {mostrarSugerencias && consultaQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl z-40 max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {buscandoProducto ? (
                    <div className="p-4 text-center text-xs text-slate-400 uppercase tracking-widest">
                      Buscando productos...
                    </div>
                  ) : consultaResultados.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400 italic">
                      Sin coincidencias para "{consultaQuery}".
                    </div>
                  ) : (
                    consultaResultados.map((p: any) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => seleccionarProductoConsulta(p)}
                        className="w-full px-5 py-3.5 text-left hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 uppercase truncate">{p.nombre}</div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-mono">
                              REF: {p.referencia || "S/R"}
                            </span>
                            <span className="text-[10px] text-slate-400 uppercase">{p.categoria || "General"}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-medium text-indigo-600">{formatCOP(p.precio_venta || 0)}</div>
                          <div className={`text-[10px] font-medium ${Number(p.cantidad) > 0 ? "text-emerald-600" : "text-rose-500"}`}>
                            Stock: {p.cantidad}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center justify-between ml-1">
                <label className="text-[10px] text-slate-400 uppercase tracking-widest">Filtro de Fechas (Opcional)</label>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const offset = now.getTimezoneOffset() * 60000;
                      const hoy = new Date(now.getTime() - offset).toISOString().split("T")[0];
                      setConsultaStartDate(hoy);
                      setConsultaEndDate(hoy);
                    }}
                    className="text-[9px] text-indigo-600 hover:underline uppercase"
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConsultaStartDate("");
                      setConsultaEndDate("");
                    }}
                    className="text-[9px] text-slate-400 hover:text-indigo-600 hover:underline uppercase"
                  >
                    Todo el Histórico
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-2xl border border-slate-200">
                <input
                  type="date"
                  value={consultaStartDate}
                  onChange={(e) => setConsultaStartDate(e.target.value)}
                  className="bg-transparent px-3 py-2.5 text-xs outline-none text-slate-700 w-full"
                />
                <span className="text-slate-300">→</span>
                <input
                  type="date"
                  value={consultaEndDate}
                  onChange={(e) => setConsultaEndDate(e.target.value)}
                  className="bg-transparent px-3 py-2.5 text-xs outline-none text-slate-700 w-full"
                />
              </div>
            </div>

            <div className="lg:col-span-2 flex justify-end">
              <button
                type="button"
                disabled={!auditoriaProducto}
                onClick={handleExportarAuditoriaProducto}
                className="w-full py-4 px-5 bg-emerald-600 text-white rounded-2xl text-[11px] font-medium uppercase tracking-widest hover:bg-slate-900 transition-all shadow-lg shadow-emerald-100 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center gap-2"
              >
                <span>📥</span> Excel
              </button>
            </div>
          </div>

          {errorAuditoria && (
            <div className="p-5 bg-rose-50 border border-rose-200 rounded-3xl text-rose-700 text-xs font-medium flex items-center gap-3">
              <span>⚠️</span> {errorAuditoria}
            </div>
          )}

          {loadingAuditoria ? (
            <div className="bg-white rounded-[40px] border border-slate-200 p-24 text-center">
              <div className="inline-block w-12 h-12 border-4 border-indigo-50 border-t-indigo-600 rounded-full animate-spin"></div>
              <p className="mt-5 text-slate-400 uppercase text-[10px] tracking-[0.2em]">Consultando existencias y ventas del producto...</p>
            </div>
          ) : !auditoriaProducto ? (
            <div className="bg-white rounded-[40px] border border-dashed border-slate-200 p-20 text-center space-y-3">
              <div className="text-5xl opacity-60">📦</div>
              <h3 className="text-lg text-slate-700 font-medium">Busca un producto por referencia o nombre</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Aquí podrás consultar cuántas unidades existen, cuántas se han vendido, en qué fechas, a qué precios se vendieron, cuántas quedan en stock y qué vendedor realizó cada venta.
              </p>
            </div>
          ) : (
            <div className="space-y-8">

              {/* Encabezado del Producto Consultado */}
              <div className="bg-slate-950 text-white p-8 rounded-[40px] flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 rounded-xl text-[10px] uppercase tracking-widest font-mono">
                      REF: {auditoriaProducto.producto.referencia || "SIN REFERENCIA"}
                    </span>
                    <span className="px-3 py-1 bg-white/10 text-slate-300 rounded-xl text-[10px] uppercase tracking-widest">
                      {auditoriaProducto.producto.categoria}
                    </span>
                    {auditoriaProducto.producto.es_servicio && (
                      <span className="px-3 py-1 bg-sky-500/20 text-sky-300 rounded-xl text-[10px] uppercase tracking-widest">
                        ⚡ Servicio
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl md:text-3xl uppercase tracking-tight font-medium">
                    {auditoriaProducto.producto.nombre}
                  </h2>
                </div>
                <div className="flex items-center gap-6 shrink-0">
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 uppercase tracking-widest block">Precio Catálogo</span>
                    <span className="text-2xl text-emerald-400 font-medium">{formatCOP(auditoriaProducto.producto.precio_venta)}</span>
                  </div>
                  <div className="w-px h-10 bg-white/10"></div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 uppercase tracking-widest block">Total Recaudado</span>
                    <span className="text-2xl text-white font-medium">{formatCOP(auditoriaProducto.resumen.total_recaudado)}</span>
                  </div>
                </div>
              </div>

              {/* 4 Tarjetas KPI Principales */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
                <div className="bg-white p-7 rounded-[36px] border border-slate-200 shadow-sm">
                  <span className="text-[10px] uppercase tracking-[0.25em] text-indigo-500 block mb-2">Total Existentes (Histórico)</span>
                  <div className="text-4xl text-slate-900 font-medium tracking-tighter">
                    {auditoriaProducto.resumen.total_existencia_historica}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-3">
                    Entradas en Kardex: <strong className="text-slate-600">{auditoriaProducto.resumen.total_ingresado_kardex}</strong>
                  </p>
                </div>

                <div className="bg-white p-7 rounded-[36px] border border-slate-200 shadow-sm">
                  <span className="text-[10px] uppercase tracking-[0.25em] text-rose-500 block mb-2">Total Vendidos</span>
                  <div className="text-4xl text-rose-600 font-medium tracking-tighter">
                    {auditoriaProducto.resumen.total_vendido}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-3">
                    En <strong className="text-slate-600">{auditoriaProducto.resumen.total_operaciones_venta}</strong> venta(s) registrada(s)
                  </p>
                </div>

                <div className="bg-white p-7 rounded-[36px] border-2 border-emerald-100 shadow-sm">
                  <span className="text-[10px] uppercase tracking-[0.25em] text-emerald-600 block mb-2">Quedan en Stock</span>
                  <div className="text-4xl text-emerald-600 font-medium tracking-tighter">
                    {auditoriaProducto.resumen.stock_actual}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-3">
                    {auditoriaProducto.resumen.apartados_pendientes > 0
                      ? <>Apartados pendientes: <strong className="text-amber-600">{auditoriaProducto.resumen.apartados_pendientes}</strong></>
                      : "Disponibles en inventario actual"}
                  </p>
                </div>

                <div className="bg-white p-7 rounded-[36px] border border-slate-200 shadow-sm">
                  <span className="text-[10px] uppercase tracking-[0.25em] text-amber-500 block mb-2">Precios Vendidos</span>
                  <div className="text-2xl text-slate-900 font-medium tracking-tighter">
                    {auditoriaProducto.resumen.precio_minimo !== null
                      ? auditoriaProducto.resumen.precio_minimo === auditoriaProducto.resumen.precio_maximo
                        ? formatCOP(auditoriaProducto.resumen.precio_minimo)
                        : `${formatCOP(auditoriaProducto.resumen.precio_minimo)} – ${formatCOP(auditoriaProducto.resumen.precio_maximo)}`
                      : "Sin ventas"}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-3">
                    Promedio: <strong className="text-slate-600">{formatCOP(auditoriaProducto.resumen.precio_promedio || 0)}</strong>
                  </p>
                </div>
              </div>

              {/* Resúmenes por Precio y por Vendedor */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                {/* Resumen por Precio de Venta */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
                  <h3 className="text-lg text-slate-900 font-medium tracking-tight flex items-center gap-3 mb-6">
                    <span className="w-2.5 h-7 bg-amber-500 rounded-full"></span> Precios a los que se ha Vendido
                  </h3>
                  {auditoriaProducto.resumen_precios.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400 italic">No hay ventas registradas para este producto.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="text-[10px] text-slate-400 uppercase tracking-widest border-b border-slate-100">
                            <th className="pb-3">Precio Unitario</th>
                            <th className="pb-3 text-center">Cantidad</th>
                            <th className="pb-3 text-center">Ventas</th>
                            <th className="pb-3 text-right">Total Recaudado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 text-sm">
                          {auditoriaProducto.resumen_precios.map((rp: any, idx: number) => (
                            <tr key={idx} className="hover:bg-slate-50/70">
                              <td className="py-3.5 font-medium text-slate-900">{formatCOP(rp.precio_unitario)}</td>
                              <td className="py-3.5 text-center">
                                <span className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-medium">
                                  {rp.cantidad} und
                                </span>
                              </td>
                              <td className="py-3.5 text-center text-xs text-slate-500">{rp.operaciones}</td>
                              <td className="py-3.5 text-right font-medium text-emerald-600">{formatCOP(rp.subtotal)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Resumen por Vendedor */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
                  <h3 className="text-lg text-slate-900 font-medium tracking-tight flex items-center gap-3 mb-6">
                    <span className="w-2.5 h-7 bg-indigo-600 rounded-full"></span> Ventas por Vendedor
                  </h3>
                  {auditoriaProducto.resumen_vendedores.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400 italic">No hay vendedores registrados para este producto.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="text-[10px] text-slate-400 uppercase tracking-widest border-b border-slate-100">
                            <th className="pb-3">Vendedor</th>
                            <th className="pb-3 text-center">Unidades</th>
                            <th className="pb-3 text-center">Operaciones</th>
                            <th className="pb-3 text-right">Total Vendido</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 text-sm">
                          {auditoriaProducto.resumen_vendedores.map((rv: any, idx: number) => (
                            <tr key={idx} className="hover:bg-slate-50/70">
                              <td className="py-3.5 font-medium text-slate-900 uppercase">{rv.vendedor}</td>
                              <td className="py-3.5 text-center">
                                <span className="px-3 py-1 bg-emerald-50 text-emerald-700 rounded-xl text-xs font-medium">
                                  {rv.cantidad} und
                                </span>
                              </td>
                              <td className="py-3.5 text-center text-xs text-slate-500">{rv.operaciones}</td>
                              <td className="py-3.5 text-right font-medium text-slate-900">{formatCOP(rv.subtotal)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Tabla Detallada: Historial de Ventas del Producto */}
              <div className="bg-white rounded-[40px] border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-8 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xl text-slate-900 font-medium tracking-tight flex items-center gap-3">
                      <span className="w-2.5 h-7 bg-emerald-500 rounded-full"></span> Historial Detallado de Ventas del Producto
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 ml-5">
                      Fechas exactas, precio unitario vendido, cantidad, método de pago y vendedor responsable.
                    </p>
                  </div>
                  <span className="px-4 py-2 bg-slate-50 border border-slate-100 rounded-full text-[10px] uppercase tracking-widest text-slate-500">
                    {auditoriaProducto.ventas.length} registro(s)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[850px]">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-100 text-[10px] text-slate-400 uppercase tracking-[0.2em]">
                        <th className="py-4 px-6">Fecha y Hora</th>
                        <th className="py-4 px-4">Documento</th>
                        <th className="py-4 px-4">Vendedor</th>
                        <th className="py-4 px-4">Cliente</th>
                        <th className="py-4 px-4">Método Pago</th>
                        <th className="py-4 px-4 text-center">Cantidad</th>
                        <th className="py-4 px-4 text-right">Precio Vendido</th>
                        <th className="py-4 px-6 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {auditoriaProducto.ventas.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-20 text-center text-slate-300 uppercase tracking-widest italic">
                            No se registran ventas de este producto en el rango seleccionado.
                          </td>
                        </tr>
                      ) : (
                        auditoriaProducto.ventas.map((v: any, idx: number) => {
                          const doc = v.tipo_factura === "ELECTRONICA" ? `${v.prefijo || "FE"}-${v.consecutivo}` : `#${v.factura_id}`;
                          return (
                            <tr key={`${v.tipo_factura}-${v.venta_id}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-4 px-6 whitespace-nowrap text-slate-700">
                                {formatDateTime(v.fecha)}
                              </td>
                              <td className="py-4 px-4">
                                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-medium uppercase ${v.tipo_factura === "ELECTRONICA" ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`}>
                                  {v.tipo_factura === "ELECTRONICA" ? "FE" : "POS"} {doc}
                                </span>
                              </td>
                              <td className="py-4 px-4 font-medium text-slate-900 uppercase">
                                {v.vendedor}
                              </td>
                              <td className="py-4 px-4 text-slate-600 uppercase">
                                {v.cliente}
                              </td>
                              <td className="py-4 px-4">
                                <span className="px-2.5 py-1 bg-slate-100 text-slate-600 rounded-lg text-[10px] uppercase">
                                  {v.metodo_pago || "—"}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-center">
                                <span className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-lg font-medium">
                                  {v.cantidad}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-right font-medium text-slate-800">
                                {formatCOP(v.precio_unitario)}
                              </td>
                              <td className="py-4 px-6 text-right font-medium text-emerald-700">
                                {formatCOP(v.subtotal)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {auditoriaProducto.ventas.length > 0 && (
                      <tfoot>
                        <tr className="bg-slate-900 text-white text-xs font-medium">
                          <td colSpan={5} className="py-4 px-6 uppercase tracking-widest">
                            Totales del Producto Consultado
                          </td>
                          <td className="py-4 px-4 text-center text-sm">
                            {auditoriaProducto.resumen.total_vendido} und
                          </td>
                          <td className="py-4 px-4 text-right text-slate-300">
                            Prom: {formatCOP(auditoriaProducto.resumen.precio_promedio)}
                          </td>
                          <td className="py-4 px-6 text-right text-sm text-emerald-400">
                            {formatCOP(auditoriaProducto.resumen.total_recaudado)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default Kardex;
