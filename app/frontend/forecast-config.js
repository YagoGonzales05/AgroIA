// Vista previa local de VS Code. El servidor Python ofrece el modelo y las API.
const localPreview = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if (localPreview && location.port !== '4173') {
  location.replace('http://127.0.0.1:4173/' + location.search + location.hash);
}
export const forecastEndpoint = localPreview ? '/api/forecast/latest' : '';
