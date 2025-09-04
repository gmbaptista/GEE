// ===================================================================
//                        PARÂMETROS DE ENTRADA
// ===================================================================

var startDate = '2021-01-01';
var endDate   = '2021-12-31';

// Defina os pontos do transecto
var ptA = ee.Geometry.Point([-48.159, -15.813]); // Pôr do Sol
var ptB = ee.Geometry.Point([-47.7792, -15.7952]); // Barragem do Paranoá

// Espaçamento entre pontos do transecto (em metros)
var spacing_m = 1000; // 1 km

// ===================================================================
//                  GERAÇÃO DOS PONTOS DO TRANSECTO
//                  *** MÉTODO CORRIGIDO E DEFINITIVO ***
// ===================================================================

// 1. Cria a linha completa do transecto
var transectLine = ee.Geometry.LineString([ptA, ptB]);

// 2. Divide a linha em segmentos de 'spacing_m' de comprimento.
// O resultado é um ee.Geometry.MultiLineString
var segments = transectLine.cutLines({
  distances: ee.List.sequence(0, transectLine.length(), spacing_m),
  maxError: 1 // Define um erro máximo de 1 metro
});

// 3. Mapeia sobre cada segmento de linha e calcula seu ponto central (centróide)
// Isso cria uma coleção de pontos ao longo do transecto original.
var points = ee.FeatureCollection(segments.geometries().map(function(line) {
  // Converte a geometria da linha para ee.Feature e pega seu centróide
  return ee.Feature(ee.Geometry(line).centroid());
}));

// Adiciona a linha e os pontos ao mapa para verificação visual
Map.centerObject(transectLine, 11);
Map.addLayer(transectLine, {color: 'red'}, 'Linha do Transecto');
Map.addLayer(points, {color: 'blue'}, 'Pontos do Transecto');

// ===================================================================
//                      COLETA E PROCESSAMENTO DE DADOS
// ===================================================================

// --- DADOS DE LUZ NOTURNA (VIIRS) ---
var viirs = ee.ImageCollection('NOAA/VIIRS/DNB/MONTHLY_V1/VCMCFG')
              .filterDate(startDate, endDate)
              .select('avg_rad');
var luzNoturna = viirs.mean().rename('luz_noturna');

// --- DADOS DE TEMPERATURA (MODIS) ---
var modisLST = ee.ImageCollection('MODIS/061/MOD11A2')
                 .filterDate(startDate, endDate);

// Função para converter Kelvin para Celsius e aplicar o fator de escala
var toCelsius = function(image) {
  var temp_diurna = image.select('LST_Day_1km')
                         .multiply(0.02).subtract(273.15)
                         .rename('temp_diurna_C');
  var temp_noturna = image.select('LST_Night_1km')
                          .multiply(0.02).subtract(273.15)
                          .rename('temp_noturna_C');
  return temp_diurna.addBands(temp_noturna);
};

var temperatura = modisLST.map(toCelsius).mean();

// Combina as bandas de luz e temperatura em uma única imagem
var finalImage = luzNoturna.addBands(temperatura);

// ===================================================================
//                      EXTRAÇÃO E ANÁLISE DOS DADOS
// ===================================================================

// Extrai os valores da imagem para cada ponto do transecto
var transectData = finalImage.reduceRegions({
  collection: points,
  reducer: ee.Reducer.mean(),
  scale: 1000 // Escala correspondente aos dados MODIS/VIIRS
});

// Remove pontos onde os dados podem ser nulos para evitar erros no gráfico
transectData = transectData.filter(ee.Filter.notNull(['luz_noturna', 'temp_diurna_C', 'temp_noturna_C']));

// ===================================================================
//                  GRÁFICOS, CORRELAÇÃO E EXPORTAÇÃO
// ===================================================================

// --- Gráfico 1: Luz Noturna vs. Temperatura de Superfície DIURNA ---
var chartDiurno = ui.Chart.feature.byFeature({
    features: transectData,
    xProperty: 'luz_noturna',
    yProperties: ['temp_diurna_C']
  })
  .setChartType('ScatterChart')
  .setOptions({
    title: 'Luz Noturna vs. Temperatura de Superfície Diurna (2021)',
    hAxis: {title: 'Luz Noturna (avg_rad)'},
    vAxis: {title: 'Temperatura Diurna (°C)'},
    pointSize: 4,
    trendlines: {
      0: {
        type: 'linear',
        color: 'green',
        lineWidth: 2,
        opacity: 0.7,
        showR2: true, // Mostra o R² (coeficiente de determinação)
        visibleInLegend: true
      }
    }
  });

print('Gráfico e Correlação (Diurno):', chartDiurno);

// --- Gráfico 2: Luz Noturna vs. Temperatura de Superfície NOTURNA ---
var chartNoturno = ui.Chart.feature.byFeature({
    features: transectData,
    xProperty: 'luz_noturna',
    yProperties: ['temp_noturna_C']
  })
  .setChartType('ScatterChart')
  .setOptions({
    title: 'Luz Noturna vs. Temperatura de Superfície Noturna (2021)',
    hAxis: {title: 'Luz Noturna (avg_rad)'},
    vAxis: {title: 'Temperatura Noturna (°C)'},
    pointSize: 4,
    trendlines: {
      0: {
        type: 'linear',
        color: 'purple',
        lineWidth: 2,
        opacity: 0.7,
        showR2: true,
        visibleInLegend: true
      }
    }
  });

print('Gráfico e Correlação (Noturno):', chartNoturno);

// --- Exportar os dados para o Google Drive ---
Export.table.toDrive({
  collection: transectData,
  description: 'Exportacao_Dados_Transecto_Luz_e_Temperatura_2021',
  folder: 'GEE_Exports',
  fileNamePrefix: 'dados_transecto_VIIRS_MODIS_2021',
  fileFormat: 'CSV',
  selectors: ['luz_noturna', 'temp_diurna_C', 'temp_noturna_C', '.geo']
});