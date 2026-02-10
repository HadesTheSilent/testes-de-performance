import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';
import { SharedArray } from 'k6/data';


const errorRate = new Rate('errors');


export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 50 },
    { duration: '30s', target: 100 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    'http_req_duration': ['p(95)<500'],
    'http_req_failed': ['rate<0.01'],
    'errors': ['rate<0.1'],
  },
};

const BASE_URL = 'http://localhost:3000/api';
let authToken = '';

export function setup() {
  const loginPayload = JSON.stringify({
    username: 'admin',
    password: 'admin',
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
    },
  };

  const loginRes = http.post(`${BASE_URL}/login`, loginPayload, params);
  
  check(loginRes, {
    'login bem-sucedido': (r) => r.status === 201 || r.status === 200,
  });

  let token = '';
  try {
    const response = JSON.parse(loginRes.body);
    token = response.accessToken;
  } catch (e) {
    console.error('Erro ao fazer login:', e);
  }

  return { token };
}

export default function (data) {
  const token = data.token;
  
  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  };
  
  let listResponse = http.get(`${BASE_URL}/products`, params);
  
  let listCheck = check(listResponse, {
    'GET /products - status é 200': (r) => r.status === 200,
    'GET /products - tem produtos': (r) => {
      try {
        const body = JSON.parse(r.body);
        return Array.isArray(body) && body.length > 0;
      } catch (e) {
        return false;
      }
    },
    'GET /products - tempo de resposta < 500ms': (r) => r.timings.duration < 500,
  });
  
  errorRate.add(!listCheck);
  
  sleep(1);
  

  let productId;
  try {
    const products = JSON.parse(listResponse.body);
    if (products && products.length > 0) {
      productId = products[Math.floor(Math.random() * products.length)].id;
      
      let getResponse = http.get(`${BASE_URL}/products/${productId}`, params);
      
      let getCheck = check(getResponse, {
        'GET /products/:id - status é 200': (r) => r.status === 200,
        'GET /products/:id - retorna produto': (r) => {
          try {
            const body = JSON.parse(r.body);
            return body && body.id === productId;
          } catch (e) {
            return false;
          }
        },
        'GET /products/:id - tempo de resposta < 300ms': (r) => r.timings.duration < 300,
      });
      
      errorRate.add(!getCheck);
    }
  } catch (e) {
    console.error('Erro ao processar produtos:', e);
    errorRate.add(1);
  }
  
  sleep(1);
  
  const newProduct = {
    name: `Produto Teste ${Date.now()}`,
    description: 'Produto criado durante teste de performance',
    itemPrice: Math.floor(Math.random() * 1000) + 10,
  };
  
  let createResponse = http.post(
    `${BASE_URL}/products`,
    JSON.stringify(newProduct),
    params
  );
  
  let createCheck = check(createResponse, {
    'POST /products - status é 201 ou 200': (r) => r.status === 201 || r.status === 200,
    'POST /products - retorna produto criado': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body && body.name === newProduct.name;
      } catch (e) {
        return false;
      }
    },
    'POST /products - tempo de resposta < 600ms': (r) => r.timings.duration < 600,
  });
  
  errorRate.add(!createCheck);
  
  let createdProductId;
  try {
    const createdProduct = JSON.parse(createResponse.body);
    if (createdProduct && createdProduct.id) {
      createdProductId = createdProduct.id;
      
      sleep(1);
      
      const updateData = {
        itemPrice: Math.floor(Math.random() * 1000) + 10,
      };
      
      let updateResponse = http.patch(
        `${BASE_URL}/products/${createdProductId}`,
        JSON.stringify(updateData),
        params
      );
      
      let updateCheck = check(updateResponse, {
        'PATCH /products/:id - status é 200': (r) => r.status === 200,
        'PATCH /products/:id - tempo de resposta < 500ms': (r) => r.timings.duration < 500,
      });
      
      errorRate.add(!updateCheck);
      
      sleep(1);
      
      let deleteResponse = http.del(`${BASE_URL}/products/${createdProductId}`, null, params);
      
      let deleteCheck = check(deleteResponse, {
        'DELETE /products/:id - status é 200 ou 204': (r) => r.status === 200 || r.status === 204,
        'DELETE /products/:id - tempo de resposta < 400ms': (r) => r.timings.duration < 400,
      });
      
      errorRate.add(!deleteCheck);
    }
  } catch (e) {
    console.error('Erro ao processar produto criado:', e);
    errorRate.add(1);
  }
  
  sleep(2);
}

export function handleSummary(data) {
  return {
    'stdout': textSummary(data, { indent: ' ', enableColors: true }),
  };
}

function textSummary(data, options) {
  const indent = options.indent || '';
  
  const httpReqs = data.metrics.http_reqs?.values?.count || 0;
  const httpReqRate = data.metrics.http_reqs?.values?.rate || 0;
  const httpReqDurationAvg = data.metrics.http_req_duration?.values?.avg || 0;
  const httpReqDurationP95 = data.metrics.http_req_duration?.values?.['p(95)'] || 0;
  const httpReqDurationP99 = data.metrics.http_req_duration?.values?.['p(99)'] || 0;
  const checksPasses = data.metrics.checks?.values?.passes || 0;
  const checksFails = data.metrics.checks?.values?.fails || 0;
  const checksTotal = checksPasses + checksFails;
  const checksSuccessRate = checksTotal > 0 ? (checksPasses / checksTotal) * 100 : 0;
  const httpReqFailedRate = data.metrics.http_req_failed?.values?.rate || 0;
  const errorsRate = data.metrics.errors?.values?.rate || 0;
  const vusMax = data.metrics.vus_max?.values?.max || 0;
  
  return `
${indent}Resumo do Teste de Performance - Produtos

${indent}Estatísticas de Requisições HTTP:
${indent}  ✓ Requisições totais: ${httpReqs}
${indent}  ✓ Taxa de requisições: ${httpReqRate.toFixed(2)}/s
${indent}  ✓ Duração média: ${httpReqDurationAvg.toFixed(2)}ms
${indent}  ✓ Duração p95: ${httpReqDurationP95.toFixed(2)}ms
${indent}  ✓ Duração p99: ${httpReqDurationP99.toFixed(2)}ms

${indent}Checks:
${indent}  ✓ Sucessos: ${checksPasses}
${indent}  ✗ Falhas: ${checksFails}
${indent}  Taxa de sucesso: ${checksSuccessRate.toFixed(2)}%

${indent}Erros:
${indent}  Taxa de erros HTTP: ${(httpReqFailedRate * 100).toFixed(2)}%
${indent}  Taxa de erros customizada: ${(errorsRate * 100).toFixed(2)}%

${indent}Usuários Virtuais:
${indent}  Máximo: ${vusMax}
`;
}
