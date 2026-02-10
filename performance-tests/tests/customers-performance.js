import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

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

function generateRandomCustomer() {
  const timestamp = Date.now();
  const randomNum = Math.floor(Math.random() * 10000);
  
  return {
    email: `cliente${timestamp}_${randomNum}@teste.com`,
    firstName: `Nome${randomNum}`,
    lastName: `Sobrenome${randomNum}`,
    phone: `(11) 9${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`,
  };
}

export default function (data) {
  const token = data.token;
  
  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  };
  
  let listResponse = http.get(`${BASE_URL}/customers`, params);
  
  let listCheck = check(listResponse, {
    'GET /customers - status é 200': (r) => r.status === 200,
    'GET /customers - retorna lista': (r) => {
      try {
        const body = JSON.parse(r.body);
        return Array.isArray(body);
      } catch (e) {
        return false;
      }
    },
    'GET /customers - tempo de resposta < 500ms': (r) => r.timings.duration < 500,
  });
  
  errorRate.add(!listCheck);
  
  sleep(1);
  
  let customerId;
  try {
    const customers = JSON.parse(listResponse.body);
    if (customers && customers.length > 0) {
      customerId = customers[Math.floor(Math.random() * customers.length)].id;
      
      let getResponse = http.get(`${BASE_URL}/customers/${customerId}`, params);
      
      let getCheck = check(getResponse, {
        'GET /customers/:id - status é 200': (r) => r.status === 200,
        'GET /customers/:id - retorna cliente': (r) => {
          try {
            const body = JSON.parse(r.body);
            return body && body.id === customerId;
          } catch (e) {
            return false;
          }
        },
        'GET /customers/:id - tempo de resposta < 300ms': (r) => r.timings.duration < 300,
      });
      
      errorRate.add(!getCheck);
      
      sleep(1);
      
      let ordersResponse = http.get(`${BASE_URL}/customers/${customerId}/orders`, params);
      
      let ordersCheck = check(ordersResponse, {
        'GET /customers/:id/orders - status é 200': (r) => r.status === 200,
        'GET /customers/:id/orders - retorna lista de pedidos': (r) => {
          try {
            const body = JSON.parse(r.body);
            return Array.isArray(body);
          } catch (e) {
            return false;
          }
        },
        'GET /customers/:id/orders - tempo de resposta < 500ms': (r) => r.timings.duration < 500,
      });
      
      errorRate.add(!ordersCheck);
    }
  } catch (e) {
    console.error('Erro ao processar clientes:', e);
    errorRate.add(1);
  }
  
  sleep(1);
  
  const newCustomer = generateRandomCustomer();
  
  let createResponse = http.post(
    `${BASE_URL}/customers`,
    JSON.stringify(newCustomer),
    params
  );
  
  let createCheck = check(createResponse, {
    'POST /customers - status é 201 ou 200': (r) => r.status === 201 || r.status === 200,
    'POST /customers - retorna cliente criado': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body && body.email === newCustomer.email;
      } catch (e) {
        return false;
      }
    },
    'POST /customers - tempo de resposta < 600ms': (r) => r.timings.duration < 600,
  });
  
  errorRate.add(!createCheck);
  
  let createdCustomerId;
  try {
    const createdCustomer = JSON.parse(createResponse.body);
    if (createdCustomer && createdCustomer.id) {
      createdCustomerId = createdCustomer.id;
      
      sleep(1);
      
      const updateData = {
        phone: `(11) 9${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`,
      };
      
      let updateResponse = http.patch(
        `${BASE_URL}/customers/${createdCustomerId}`,
        JSON.stringify(updateData),
        params
      );
      
      let updateCheck = check(updateResponse, {
        'PATCH /customers/:id - status é 200': (r) => r.status === 200,
        'PATCH /customers/:id - tempo de resposta < 500ms': (r) => r.timings.duration < 500,
      });
      
      errorRate.add(!updateCheck);
      
      sleep(1);
      
      let deleteResponse = http.del(`${BASE_URL}/customers/${createdCustomerId}`, null, params);
      
      let deleteCheck = check(deleteResponse, {
        'DELETE /customers/:id - status é 200 ou 204': (r) => r.status === 200 || r.status === 204,
        'DELETE /customers/:id - tempo de resposta < 400ms': (r) => r.timings.duration < 400,
      });
      
      errorRate.add(!deleteCheck);
    }
  } catch (e) {
    console.error('Erro ao processar cliente criado:', e);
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
${indent}Resumo do Teste de Performance - Clientes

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
