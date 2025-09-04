// =====================
// Parâmetros
// =====================
var startDate = '2001-01-01';
var endDate   = '2001-12-31';

// Defina aqui seus dois pontos do transecto (substitua pelos seus):
var ptA = ee.Geometry.Point([-48.159, -15.813]); //Por do Sol
var ptB = ee.Geometry.Point([-47.7792, -15.7952]); //Barragem do Paranoá

// Espaçamento entre pontos do transecto (em metros)
var spacing_m = 1000; // 1 km é adequado para MOD11A2 (1 km)

// =====================
// Geometria do transecto e pontos amostrais
// =====================
var line = ee.Geometry.LineString([ptA.coordinates(), ptB.coordinates()], null, false);

// Gera pontos ao longo do transecto por frações (0..comprimento) com passo 'spacing_m'
// CORREÇÃO APLICADA AQUI: Adicionado o parâmetro de erro máximo (1 metro)
var length = line.length(1); 
var distances = ee.List.sequence(0, length, spacing_m);

// Coordenadas inicial e final da linha
var coords = ee.List(line.coordinates());
var startCoord = ee.List(coords.get(0));
var endCoord   = ee.List(coords.get(coords.size().subtract(1)));

var points = ee.FeatureCollection(distances.map(function(d) {
  d = ee.Number(d);
  var frac = d.divide(length);
  var x = ee.Number(startCoord.get(0))
            .add(ee.Number(endCoord.get(0)).subtract(ee.Number(startCoord.get(0))).multiply(frac));
  var y = ee.Number(startCoord.get(1))
            .add(ee.Number(endCoord.get(1)).subtract(ee.Number(startCoord.get(1))).multiply(frac));
  return ee.Feature(ee.Geometry.Point([x, y]), {dist_m: d});
}));

// =====================
// Coleção MODIS e preparo das bandas
// =====================
var dataset = ee.ImageCollection('MODIS/061/MOD11A2')
  .filterDate(startDate, endDate)
  .filterBounds(line.buffer(5000)); // acelera processando apenas nas proximidades do transecto

// Função de preparo: escala LST, converte K e °C, aplica máscara simples (valor > 0)
var addScaledBands = function(img) {
  var dayRaw   = img.select('LST_Day_1km');
  var nightRaw = img.select('LST_Night_1km');

  // Máscaras simples para remover fill/sem dados
  var maskDay   = dayRaw.gt(0);
  var maskNight = nightRaw.gt(0);

  // Converter para Kelvin (0.02) e depois Celsius (-273.15)
  var dayK   = dayRaw.multiply(0.02).updateMask(maskDay).rename('LST_Day_K');
  var nightK = nightRaw.multiply(0.02).updateMask(maskNight).rename('LST_Night_K');
  var dayC   = dayK.subtract(273.15).rename('LST_Day_C');
  var nightC = nightK.subtract(273.15).rename('LST_Night_C');

  // Retorna imagem apenas com bandas finais
  return ee.Image.cat([dayK, dayC, nightK, nightC])
           .copyProperties(img, ['system:time_start']);
};

// Aplica o preparo em cada cena
var processed = dataset.map(addScaledBands);

// =====================
// Média do período
// =====================
var meanImg = processed.mean()
  .set('period_start', startDate)
  .set('period_end',   endDate);

// =====================
// Amostragem ao longo do transecto (média do período)
// =====================
var samples = meanImg.sampleRegions({
  collection: points,
  properties: ['dist_m'],
  scale: 1000,       // resolução nominal do MOD11A2
  geometries: true   // mantém a geometria do ponto no CSV
});

// =====================
// Exportar CSV para o Google Drive
// =====================
Export.table.toDrive({
  collection: samples,
  description: 'Transecto_MODIS_LST_media_' + startDate + '_a_' + endDate,
  fileFormat: 'CSV'
});

// Paleta do exemplo do catálogo
var palette = [
  '040274','040281','0502a3','0502b8','0502ce','0502e6',
  '0602ff','235cb1','307ef3','269db1','30c8e2','32d3ef',
  '3be285','3ff38f','86e26f','3ae237','b5e22e','d6e21f',
  'fff705','ffd611','ffb613','ff8b13','ff6e08','ff500d',
  'ff0000','de0101','c21301','a71001','911003'
];

// Viz em Celsius (opcional)
var vizC = {min: 5, max: 45, palette: palette};
Map.addLayer(meanImg.select('LST_Night_C'), vizC, 'LST Noite (°C) - média');
Map.addLayer(meanImg.select('LST_Day_C'),   vizC, 'LST Dia (°C) - média');

// =====================
// Visualização opcional do transecto no mapa
// =====================
Map.centerObject(line, 11);
Map.addLayer(line, {color: 'black'}, 'Transecto');