// =============================================
// Parâmetros de Entrada
// =============================================
var startDate = '2022-01-01'; // Ajustado para a disponibilidade dos dados VIIRS V22
var endDate   = '2023-01-01';

// =============================================
// 1. Carregar Dados de Luzes Noturnas (VIIRS)
// =============================================
var dataset = ee.ImageCollection('NOAA/VIIRS/DNB/ANNUAL_V22')
                  .filter(ee.Filter.date(startDate, endDate));

// Seleciona a banda 'maximum' e converte a coleção de imagem para uma única imagem
var nighttime = dataset.select('maximum').first();
var nighttimeVis = {min: 0.0, max: 60.0, palette: ['black', 'white']};


// =============================================
// 2. Definir o Transecto
// =============================================
// Defina os pontos A e B para o transecto.
// Altere as coordenadas [longitude, latitude] conforme necessário.
var ptA = ee.Geometry.Point([-48.159, -15.813]); //Por do Sol
var ptB = ee.Geometry.Point([-47.7792, -15.7952]); //Barragem do Paranoá
// Crie a linha do transecto que conecta os pontos A e B
var transectLine = ee.Geometry.LineString([ptA, ptB]);


// =============================================
// 3. Amostragem ao Longo do Transecto com Espaçamento de 1000m
// =============================================
// Carregue uma imagem MODIS para obter sua projeção (grade de 1000m)
// A data da imagem não importa, pois só precisamos da estrutura da grade/projeção.
var modisImage = ee.Image('MODIS/061/MOD11A2/2022_01_01');
var modisProjection = modisImage.projection();

// Extraia os valores dos pixels da imagem 'nighttime' ao longo do transecto.
// A amostragem é forçada a seguir a grade do MODIS (escala de 1000m)
// 'geometries: true' garante que a localização de cada ponto amostrado seja salva.
var transectSamples = nighttime.sample({
  region: transectLine,
  projection: modisProjection, 
  geometries: true 
});

// Imprime os dados amostrados no console para verificação
print('Amostras do Transecto:', transectSamples);


// =============================================
// 4. Visualização no Mapa
// =============================================
// Adicione as camadas ao mapa
Map.addLayer(nighttime, nighttimeVis, 'Nighttime VIIRS');
Map.addLayer(transectLine, {color: 'FF0000'}, 'Linha do Transecto'); // Vermelho
Map.addLayer(transectSamples, {color: 'FFFF00'}, 'Pontos Amostrados (1000m)'); // Amarelo

// Centralize o mapa no transecto com o nível de zoom especificado
Map.centerObject(transectLine, 11);


// =============================================
// 5. Exportar os Dados para o Google Drive
// =============================================
// Exporta a FeatureCollection de amostras como um arquivo CSV.
// Após rodar o script, vá até a aba "Tasks" e clique em "Run" para iniciar a exportação.
Export.table.toDrive({
  collection: transectSamples,
  description: 'transecto_luzes_noturnas_VIIRS_1000m',
  folder: 'GEE_Exports', // Opcional: nome da pasta no seu Google Drive
  fileNamePrefix: 'dados_transecto_VIIRS',
  fileFormat: 'CSV'
});