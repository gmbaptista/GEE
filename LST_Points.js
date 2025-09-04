// ================================
// 1) Parâmetros e pontos de interesse
// ================================
var inicio = '2001-01-01';
var fim    = '2001-12-31';

// Substitua pelas suas coordenadas [lon, lat]
var ponto1 = ee.Geometry.Point([-47.88279, -15.7938]); // Ex: Centro de Brasília
var ponto2 = ee.Geometry.Point([-47.9947, -15.6613]); // Ex: Parque Nacional de Brasília

var regioes = ee.FeatureCollection([
  ee.Feature(ponto1, {nome: 'Ponto 1'}),
  ee.Feature(ponto2, {nome: 'Ponto 2'})
]);

// ================================
// 2) Coleção MODIS e função de conversão para Celsius
// ================================
var dataset = ee.ImageCollection('MODIS/061/MOD11A2')
  .filterDate(inicio, fim);

// Função: pega uma banda de LST (Day/Night), aplica escala e renomeia para LST_C
function toCelsius(img, bandName) {
  var c = img.select(bandName)
    .multiply(0.02)          // DN -> Kelvin
    .subtract(273.15)        // Kelvin -> Celsius
    .rename('LST_C');
  
  // Mantém metadados (inclusive o tempo) para o gráfico
  return c.copyProperties(img, img.propertyNames());
}

// Cria coleções já em Celsius para Dia e Noite
var lstDayC = dataset.map(function(img) { return toCelsius(img, 'LST_Day_1km'); });
var lstNightC = dataset.map(function(img) { return toCelsius(img, 'LST_Night_1km'); });

// ================================
// 3) Gráficos: um por período (Dia e Noite), com as 2 séries (Ponto 1 e Ponto 2)
// ================================
var chartDay = ui.Chart.image.seriesByRegion({
  imageCollection: lstDayC,
  regions: regioes,
  reducer: ee.Reducer.mean(),  // para ponto, mean ou first funcionam; mean dá robustez caso use um pequeno buffer
  band: 'LST_C',
  scale: 1000,
  seriesProperty: 'nome',
  xProperty: 'system:time_start'
})
.setChartType('LineChart')
.setOptions({
  title: 'MODIS LST (Diurno) em °C — 2001',
  hAxis: { title: 'Data' },
  vAxis: { title: 'Temperatura (°C)' },
  legend: { position: 'bottom' },
  pointSize: 3,
  lineWidth: 2,
  series: {
    0: { color: 'blue' },
    1: { color: 'red' }
  }
});

print(chartDay);

var chartNight = ui.Chart.image.seriesByRegion({
  imageCollection: lstNightC,
  regions: regioes,
  reducer: ee.Reducer.mean(),
  band: 'LST_C',
  scale: 1000,
  seriesProperty: 'nome',
  xProperty: 'system:time_start'
})
.setChartType('LineChart')
.setOptions({
  title: 'MODIS LST (Noturno) em °C — 2001',
  hAxis: { title: 'Data' },
  vAxis: { title: 'Temperatura (°C)' },
  legend: { position: 'bottom' },
  pointSize: 3,
  lineWidth: 2,
  series: {
    0: { color: 'blue' },
    1: { color: 'red' }
  }
});

print(chartNight);

// ================================
// 4) Visualização no mapa (opcional)
// ================================
Map.setCenter(-47.884497542982324, -15.793057442613712, 11);

var visCelsius = {
  min: 10,   // ajuste conforme sua região/época
  max: 45,
  palette: [
    '040274','0502a3','0502e6','235cb1','269db1','30c8e2','32d3ef',
    '3be285','3ff38f','86e26f','3ae237','b5e22e','d6e21f','fff705',
    'ffd611','ffb613','ff8b13','ff6e08','ff500d','ff0000'
  ]
};

// Média anual em °C para exibir
var mediaDia = lstDayC.mean();
var mediaNoite = lstNightC.mean();

Map.addLayer(mediaDia, visCelsius, 'LST Diurno (°C) média 2001', false);
Map.addLayer(mediaNoite, visCelsius, 'LST Noturno (°C) média 2001', false);

// Marcadores dos pontos
Map.addLayer(ponto1, {color: 'blue'}, 'Ponto 1');
Map.addLayer(ponto2, {color: 'red'}, 'Ponto 2');

// ================================
// 5) Exportar séries temporais para CSV (opcional)
//    Gera uma tabela com Data, Nome do ponto e LST_C (°C) para cada imagem
// ================================
function serieParaTabela(ic, geom, nome) {
  return ic.map(function(img) {
    var props = img.toDictionary(img.propertyNames());
    var dt = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd');
    var val = img.reduceRegion({
      reducer: ee.Reducer.mean(),
      geometry: geom,
      scale: 1000,
      bestEffort: true
    }).get('LST_C');
    return ee.Feature(null, {
      data: dt,
      nome: nome,
      LST_C: val,
      origem: ic === lstDayC ? 'Dia' : 'Noite'
    }).copyProperties(img, ['system:index']);
  });
}

var tabDiaP1   = serieParaTabela(lstDayC,   ponto1, 'Ponto 1');
var tabDiaP2   = serieParaTabela(lstDayC,   ponto2, 'Ponto 2');
var tabNoiteP1 = serieParaTabela(lstNightC, ponto1, 'Ponto 1');
var tabNoiteP2 = serieParaTabela(lstNightC, ponto2, 'Ponto 2');

// Tabela única com todas as combinações
var tabelaFinal = tabDiaP1.merge(tabDiaP2).merge(tabNoiteP1).merge(tabNoiteP2);

// Exibir uma prévia na aba Console
print('Prévia da tabela (primeiros itens):', tabelaFinal.limit(10));

// Exporta para o Google Drive em CSV
Export.table.toDrive({
  collection: tabelaFinal,
  description: 'MODIS_LST_Pontos_2001_Dia_Noite_Celsius',
  fileFormat: 'CSV',
  selectors: ['data', 'origem', 'nome', 'LST_C', 'system:index']  // ordem das colunas
});