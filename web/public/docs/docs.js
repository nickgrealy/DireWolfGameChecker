window.ui = SwaggerUIBundle({
  url: '/openapi.yaml',
  dom_id: '#swagger-ui',
  deepLinking: true,
  // Never keep the access key across reloads.
  persistAuthorization: false,
  // No calls to the public validator service.
  validatorUrl: null,
});
