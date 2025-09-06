// ==========================
// Configurações iniciais
// ==========================
var dataset = ee.ImageCollection('EO1/HYPERION')
  .filterDate('2001-07-01', '2001-07-30');

// RGB de referência (opcional, para inspeção visual)
var rgb = dataset.select(['B050', 'B023', 'B015']);
var rgbVis = {min: 1000, max: 14000, gamma: 2.5};

// Imagem composta (mediana) no período
var img = dataset.median();

// Seleção das bandas necessárias
var b185 = img.select('B185');
var b188 = img.select('B188');

// Cálculo do ICO2 bruto
var ico2 = b188.subtract(b185).rename('ICO2');

// ==========================
// Definição do transecto (Ponto 1 -> Ponto 2)
// Substitua pelas suas coordenadas
// ==========================
var pt1 = ee.Geometry.Point([-48.0159, -15.5621]);  // Ponto 1
var pt2 = ee.Geometry.Point([-48.1175, -16.0029]);  // Ponto 2

var transect = ee.Geometry.LineString([pt1.coordinates(), pt2.coordinates()]);
var aoi = transect.buffer(2500);   // buffer de 2500 m ao redor do transecto para normalização

// ==========================
// Normalização robusta [0, 1] por percentis no AOI
// ==========================
var scale = 30;  // Hyperion ~30 m
var perc = ico2.reduceRegion({
  reducer: ee.Reducer.percentile([2, 98]),
  geometry: aoi,
  scale: scale,
  maxPixels: 1e13,
  tileScale: 4
});

// Os nomes das chaves seguem o padrão <banda>_pXX
var p2 = ee.Number(perc.get('ICO2_p2'));
var p98 = ee.Number(perc.get('ICO2_p98'));

// Evita divisão por zero e valores vazios
var denom = p98.subtract(p2);
var ico2Norm = ee.Image(
  ee.Algorithms.If(
    denom.neq(0),
    ico2.subtract(p2).divide(denom),
    ico2.multiply(0).add(0.5)  // fallback neutro se p2 == p98
  )
).rename('ICO2_norm').clamp(0, 1);

// ==========================
// Amostragem ao longo do transecto sem usar interpolate
// Criamos pontos equiespaçados entre pt1 e pt2 por
// interpolação linear de coordenadas (robusto e válido).
// ==========================
var lineLength = transect.length(1); // metros
var step = 30; // passo em metros ao longo do perfil (ajuste conforme necessário)
var nSteps = lineLength.divide(step).ceil(); // número de segmentos
var n = ee.Number(nSteps);

// Coordenadas dos extremos
var coords = ee.List(transect.coordinates());
var c0 = ee.List(coords.get(0));
var c1 = ee.List(coords.get(1));
var x0 = ee.Number(c0.get(0));
var y0 = ee.Number(c0.get(1));
var x1 = ee.Number(c1.get(0));
var y1 = ee.Number(c1.get(1));

// Gera t no intervalo [0, 1] em n+1 pontos, e cria pontos
var indices = ee.List.sequence(0, n);
var samplePoints = ee.FeatureCollection(indices.map(function(i) {
  i = ee.Number(i);
  var t = i.divide(n); // fração ao longo da linha (0..1)
  var x = x0.add(x1.subtract(x0).multiply(t));
  var y = y0.add(y1.subtract(y0).multiply(t));
  var pt = ee.Geometry.Point([x, y]);
  var dist = lineLength.multiply(t); // distância acumulada em metros
  return ee.Feature(pt, {'distance_m': dist});
}));

// ==========================
// Amostrar as bandas ICO2 e ICO2_norm nos pontos
// ==========================
var imgToSample = ico2.addBands(ico2Norm);
var samples = imgToSample.sampleRegions({
  collection: samplePoints,
  scale: scale,
  geometries: true
});

// ==========================
// Gráfico do perfil no Console
// (ui.Chart.feature.byFeature é a API correta para esse caso)
// ==========================
var chart = ui.Chart.feature.byFeature(
  samples.sort('distance_m'),
  'distance_m',
  ['ICO2', 'ICO2_norm']
).setOptions({
  title: 'Transecto ICO2 (B188 - B185)',
  hAxis: {title: 'Distância ao longo do transecto (m)'},
  vAxis1: {title: 'Valor'},
  vAxis2: {title: 'Valor'},
  lineWidth: 2,
  pointSize: 3,
  series: {
    0: {targetAxisIndex: 0, color: 'yellow'},   // ICO2 (bruto)
    1: {targetAxisIndex: 1, color: 'red'}     // ICO2_norm [0..1]
  },
  legend: {position: 'right'}
});
print(chart);

// ==========================
// Visualização no mapa
// ==========================
Map.setCenter(-47.88279, -15.7938, 10); // Brasília, ajuste conforme seu AOI
Map.addLayer(rgb.median().clip(aoi), rgbVis, 'RGB (mediana)', false);
Map.addLayer(ico2Norm.clip(aoi), {min: 0, max: 1, palette: ['#0000ff', '#ffff00', '#ff0000']}, 'ICO2_norm [0-1]');
Map.addLayer(transect, {color: 'white'}, 'Transecto');
Map.addLayer(samplePoints, {color: 'black'}, 'Pontos do perfil', false);

// ==========================
// Exportação para CSV no Google Drive
// Pasta: GEE_Exports
// ==========================
Export.table.toDrive({
  collection: samples.select(['distance_m', 'ICO2', 'ICO2_norm', '.geo']),
  description: 'ICO2_transecto_Hyperion',
  folder: 'GEE_Exports',
  fileFormat: 'CSV'
});