// ---------------------------
// 1) Dataset e visualização
// ---------------------------
var viirs_ntl = ee.ImageCollection("projects/sat-io/open-datasets/srunet-npp-viirs-ntl");

// Lista de anos (a partir do system:index)
var years = ee.List(viirs_ntl.aggregate_array('system:index')).distinct().sort();

// Função para visualizar cada imagem (uma por ano)
function visualizeNightLights(collection) {
  years.evaluate(function(yearList) {
    yearList.forEach(function(year) {
      var yearImage = collection
        .filter(ee.Filter.eq('system:index', year))
        .first();
      if (yearImage) {
        Map.addLayer(yearImage, {
          min: 0,
          max: 60,
          palette: ['#FFFFE0', '#FFFF00', '#FFE135', '#FFD700', '#FFC200',
                    '#FFA500', '#FF8C00', '#FF7518', '#FF4D00', '#FF0000']
        }, 'Nighttime Lights ' + year);
      }
    });
  });
}

// Centraliza o mapa (ex.: Brasília); ajuste conforme necessário
Map.setCenter(-47.88286, -15.79386, 10);

// Chama a visualização
visualizeNightLights(viirs_ntl);

// Estilo do mapa (opcional)
var snazzy = require("users/aazuspan/snazzy:styles");
snazzy.addStyle("https://snazzymaps.com/style/38/shades-of-grey", "Greyscale");

// -------------------------------------------------------------
// 2) Defina os pontos do transecto e o espaçamento entre amostras
// -------------------------------------------------------------
// Edite esta lista com os pontos do seu transecto (lon, lat).
// Pode ter 2 pontos (reta) ou vários (polilinha):
var transectPoints = [
  [-48.159, -15.813],  // Ponto inicial
//  [-47.90, -15.80],  // Opcional: intermediário(s)
  [-47.7792, -15.7952]   // Ponto final
];

// Espaçamento entre pontos de amostragem ao longo do transecto (em metros)
var stepMeters = 500;  // ajuste conforme desejado

// Constrói a linha do transecto
var transectLine = ee.Geometry.LineString(transectPoints, null, false);
Map.addLayer(transectLine, {color: 'cyan', width: 3}, 'Transecto (linha)');

// ------------------------------------------------------------------
// 3) Função robusta: gerar pontos equidistantes ao longo do transecto
//    Sem usar interpolate. Apenas funções existentes do GEE.
// ------------------------------------------------------------------
function buildTransectPoints(line, stepMeters) {
  var coords = ee.List(line.coordinates());
  var numSeg = coords.length().subtract(1); // número de segmentos (N-1)

  // iterate nos segmentos para gerar pontos e distâncias acumuladas
  var result = ee.Dictionary(
    ee.List.sequence(0, numSeg.subtract(1)).iterate(function(i, acc) {
      acc = ee.Dictionary(acc);
      i = ee.Number(i);

      var offset = ee.Number(acc.get('offset')); // distância acumulada antes deste segmento
      var list = ee.List(acc.get('list'));       // lista acumulada de Features

      var p0 = ee.List(coords.get(i));
      var p1 = ee.List(coords.get(i.add(1)));

      // Comprimento do segmento (m) usando distância entre pontos
      var segLen = ee.Geometry.Point(p0).distance(ee.Geometry.Point(p1));

      // Número de passos completos
      var nFull = segLen.divide(stepMeters).floor();

      // Distâncias ao longo do segmento (0, step, 2*step, ...)
      var distances = ee.List.sequence(0, nFull).map(function(k) {
        return ee.Number(k).multiply(stepMeters);
      });

      // Evita duplicar a distância 0 em segmentos após o primeiro
      distances = ee.List(ee.Algorithms.If(i.eq(0), distances, distances.slice(1)));

      // Se houver resto, adiciona o ponto no final exato do segmento
      var remainder = segLen.subtract(nFull.multiply(stepMeters));
      distances = ee.List(ee.Algorithms.If(remainder.gt(0.1), distances.add(segLen), distances));

      // Converte distâncias locais do segmento para distâncias acumuladas globais
      var absDists = distances.map(function(d) { return ee.Number(d).add(offset); });

      // Interpolação linear de coordenadas (lon/lat) no segmento
      var lon0 = ee.Number(p0.get(0));
      var lat0 = ee.Number(p0.get(1));
      var lon1 = ee.Number(p1.get(0));
      var lat1 = ee.Number(p1.get(1));

      var feats = absDists.map(function(dAbs) {
        dAbs = ee.Number(dAbs);
        var dLocal = dAbs.subtract(offset);
        var frac = dLocal.divide(segLen);

        var lon = lon0.add(lon1.subtract(lon0).multiply(frac));
        var lat = lat0.add(lat1.subtract(lat0).multiply(frac));
        var geom = ee.Geometry.Point([lon, lat]);

        return ee.Feature(geom, { distance_m: dAbs });
      });

      // Atualiza acumuladores
      return ee.Dictionary({
        offset: offset.add(segLen),
        list: list.cat(feats)
      });
    }, {offset: ee.Number(0), list: ee.List([])})
  );

  var featureList = ee.List(result.get('list'));
  return ee.FeatureCollection(featureList);
}

// Gera os pontos do transecto
var transectFC = buildTransectPoints(transectLine, stepMeters);
Map.addLayer(transectFC, {color: 'red'}, 'Transecto (pontos)');

// ------------------------------------------------------------
// 4) Amostragem do NTL em todos os anos ao longo do transecto
// ------------------------------------------------------------
var firstImg = ee.Image(viirs_ntl.first());
var firstBand = ee.String(firstImg.bandNames().get(0)); // Nome do 1º band do dataset
var nominalScale = firstImg.projection().nominalScale();

// Itera sobre a lista de imagens para amostrar e acumular resultados
var imgList = viirs_ntl.toList(viirs_ntl.size());

var sampledAll = ee.FeatureCollection(
  ee.List.sequence(0, imgList.size().subtract(1)).iterate(function(i, acc) {
    i = ee.Number(i);
    acc = ee.FeatureCollection(acc);

    var img = ee.Image(imgList.get(i)).select([firstBand]);
    var year = ee.String(img.get('system:index'));

    var samples = img.sampleRegions({
      collection: transectFC,
      scale: nominalScale,
      geometries: true
    })
    // Normaliza campos e adiciona XY
    .map(function(f) {
      var coords = f.geometry().coordinates();
      return f.set({
        year: year,
        ntl: f.get(firstBand),   // garante campo 'ntl'
        lon: coords.get(0),
        lat: coords.get(1)
      });
    });

    return acc.merge(samples);
  }, ee.FeatureCollection([]))
);

// ------------------------------------------------------------
// 5) Gráfico: variação temporal do NTL (mediana ao longo do transecto)
// ------------------------------------------------------------
var medianPerYear = ee.FeatureCollection(
  years.map(function(y) {
    y = ee.String(y);
    var fcY = sampledAll.filter(ee.Filter.eq('year', y));
    var medianNTL = ee.Number(fcY.reduceColumns(ee.Reducer.median(), ['ntl']).get('median'));
    return ee.Feature(null, { year: y, median_ntl: medianNTL });
  })
);

var chart = ui.Chart.feature.byFeature(medianPerYear, 'year', 'median_ntl')
  .setChartType('LineChart')
  .setOptions({
    title: 'VIIRS NTL - Mediana ao longo do transecto (por ano)',
    hAxis: { title: 'Ano' },
    vAxis: { title: 'NTL' },
    lineWidth: 2,
    pointSize: 4,
    legend: { position: 'none' }
  });

print(chart);

// -------------------------------------------------------------------
// 6) Exportar CSV: todos os anos combinados (para a pasta GEE_Exports)
// -------------------------------------------------------------------
Export.table.toDrive({
  collection: sampledAll.select(['year', 'distance_m', 'ntl', 'lon', 'lat']),
  description: 'VIIRS_NTL_transect_all_years',
  folder: 'GEE_Exports',
  fileNamePrefix: 'viirs_ntl_transect_all_years',
  fileFormat: 'CSV'
});

// -------------------------------------------------------------------
// 7) (Opcional) Exportar um CSV por ano
//     Coloque exportPerYear = true se quiser um arquivo por ano.
// -------------------------------------------------------------------
var exportPerYear = false; // mude para true se quiser um CSV por ano

if (exportPerYear) {
  years.getInfo().forEach(function(y) {
    var fcY = sampledAll.filter(ee.Filter.eq('year', y))
                        .select(['year', 'distance_m', 'ntl', 'lon', 'lat']);
    Export.table.toDrive({
      collection: fcY,
      description: 'VIIRS_NTL_transect_' + y,
      folder: 'GEE_Exports',
      fileNamePrefix: 'viirs_ntl_transect_' + y,
      fileFormat: 'CSV'
    });
  });
}
