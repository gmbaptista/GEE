// =============================
// Definição da Área de Interesse (AOI)
// =============================
var AOI = table;  

// =============================
// Definição do intervalo de datas Sentinel-2
// =============================
var startDate = ee.Date.fromYMD(2023,1,1);
var endDate = ee.Date.fromYMD(2023,12,31);

// =============================
// Coleta Sentinel-2 SR harmonizado (com filtro de nuvem ≤ 5%)
// =============================
var collectionS2 = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
    .filterDate(startDate, endDate)
    .filterBounds(AOI)
    .filter(ee.Filter.lte('CLOUDY_PIXEL_PERCENTAGE', 5));

var S2 = ee.Image(collectionS2.median())
    .clip(AOI)
    .divide(10000);  // Normalizar para reflectância

Map.addLayer(S2, {min:0, max:0.3, bands:["B4","B3","B2"]}, 'Sentinel-2 RGB');

// =============================
// Seleção de bandas relevantes
// =============================
var bands = ['B2','B3','B4','B8'];

// =============================
// Carregar MapBiomas 2022 e extrair áreas urbanas (classe 24)
// =============================
var mapbiomas = ee.Image("projects/mapbiomas-public/assets/brazil/lulc/collection10/mapbiomas_brazil_collection10_coverage_v2")
                 .select('classification_2023');

var urban = mapbiomas.eq(24).selfMask().clip(AOI);

Map.addLayer(urban, {palette:['red']}, 'Urbano MapBiomas');

// =============================
// Aplicar máscara urbana na Sentinel-2
// =============================
var S2_urban = S2.updateMask(urban);
var img = S2_urban.select(bands);

// =============================
// Funções auxiliares da PCA
// =============================
var bandNames = img.bandNames();

var getNewBandNames = function(prefix) {
  var seq = ee.List.sequence(1, bandNames.length());
  return seq.map(function(b) {
    return ee.String(prefix).cat(ee.Number(b).int());
  });
};

var getPrincipalComponents = function(centered, scale, region) {
  var arrays = centered.toArray();

  var covar = arrays.reduceRegion({
    reducer: ee.Reducer.centeredCovariance(),
    geometry: region,
    scale: scale,
    maxPixels: 1e9
  });

  var covarArray = ee.Array(covar.get('array'));
  var eigens = covarArray.eigen();

  var eigenValues = eigens.slice(1, 0, 1);
  var eigenVectors = eigens.slice(1, 1);

  var arrayImage = arrays.toArray(1);
  var principalComponents = ee.Image(eigenVectors).matrixMultiply(arrayImage);

  var sdImage = ee.Image(eigenValues.sqrt())
      .arrayProject([0]).arrayFlatten([getNewBandNames('sd')]);

  return principalComponents
      .arrayProject([0])
      .arrayFlatten([getNewBandNames('pc')])
      .divide(sdImage);
};

// =============================
// Calcular PCA (somente em área urbana)
// =============================
var pca = getPrincipalComponents(img, 10, AOI);

// =============================
// Extrair apenas PC2
// =============================
var pc2 = pca.select('pc2');

// =============================
// Calcular EVI
// =============================
var evi = S2_urban.expression(
  '2.5 * ((NIR - RED) / (NIR + 6*RED - 7.5*BLUE + 1))', {
    'NIR': S2_urban.select('B8'),
    'RED': S2_urban.select('B4'),
    'BLUE': S2_urban.select('B2')
}).rename('EVI');

// =============================
// Calcular NDVI
// =============================
var ndvi = S2_urban.expression(
  '(NIR - RED) / (NIR + RED)', {
    'NIR': S2_urban.select('B8'),
    'RED': S2_urban.select('B4')
}).rename('NDVI');

// =============================
// Calcular PRI
// =============================
var pri = S2_urban.expression(
  '(BLUE - GREEN) / (BLUE + GREEN)', {
    'BLUE': S2_urban.select('B2'),
    'GREEN': S2_urban.select('B3')
}).rename('PRI');

// =============================
// Calcular sPRI
// =============================
var spri = pri.add(1).divide(2).rename('sPRI');

// =============================
// Calcular CO2flux = NDVI * sPRI
// =============================
var co2flux = ndvi.multiply(spri).rename('CO2flux');

// Calcular percentis 90 de PC2, EVI e CO2flux
// =============================
var percentiles = pc2.addBands(evi).addBands(co2flux).reduceRegion({
  reducer: ee.Reducer.percentile([90]),
  geometry: AOI,
  scale: 10,
  maxPixels: 1e13,
  bestEffort: true
});

print('Percentis calculados:', percentiles);

var th_pc2 = ee.Number(percentiles.get('pc2'));
var th_evi = ee.Number(percentiles.get('EVI'));
var th_co2 = ee.Number(percentiles.get('CO2flux'));

// =============================
// Criar máscara final
// =============================
var mask_final = pc2.gt(th_pc2)
  .and(evi.gt(th_evi))
  .and(co2flux.gt(th_co2))
  .selfMask();



// =============================
// Exportando a máscara final como GeoTIFF
// =============================

// Definir nome de saída
var nomeArquivo = "mask_final_urbano_vegetado";

// Exportar para o Google Drive
Export.image.toDrive({
  image: mask_final.toByte(),  // converte para byte (0 e 1)
  description: nomeArquivo,
  folder: "GEE",        // opcional, pasta no Google Drive
  fileNamePrefix: nomeArquivo,
  region: AOI,                 // sua área de interesse
  scale: 10,                   // resolução em metros (Sentinel-2)
  crs: "EPSG:4326",            // sistema de referência
  maxPixels: 1e13              // permite imagens grandes
});


Export.image.toDrive({
  image: urban.toByte(),
  description: "urbano_mapbiomas",
  folder: "GEE",
  fileNamePrefix: "urbano_mapbiomas",
  region: AOI,
  scale: 30,                        // resolução MapBiomas (Landsat)
  crs: "EPSG:4326",
  maxPixels: 1e13
});

Map.addLayer(mask_final, {palette:['lightgreen']}, 'Áreas urbanas vegetadas (PC2, EVI, CO2flux)');

// =============================
// Centralizar mapa na AOI
// =============================
Map.centerObject(AOI);
