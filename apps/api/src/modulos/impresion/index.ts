export { rutasImpresion } from "./rutas";
export {
  autorizarReimpresion,
  reportarComanda,
  reservarSiguienteComanda,
  resolverAnulacionIncierta,
  type ComandaEstado,
  type ResultadoReporteComanda,
  type TrabajoComanda,
} from "./repositorio";
export {
  actualizarConfiguracionImpresion,
  crearEsperadorPruebasImpresion,
  expirarPruebaSiSigueActiva,
  iniciarPruebaImpresion,
  obtenerEstadoImpresionAdmin,
  obtenerPruebaImpresion,
  reportarPruebaImpresion,
  sincronizarConectorImpresion,
  UMBRAL_CONECTOR_CONECTADO_MS,
  type EsperadorPruebasImpresion,
} from "./configuracion";
