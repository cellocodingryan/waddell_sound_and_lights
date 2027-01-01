import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { pool } from '../db/pool.js';
import { isBusinessAdmin } from './requireBusinessAdmin.js';
import { me } from './auth.controller.js';

test('business mutation routes deny members and anonymous users before touching the database', async t => {
  process.env.MASTER_USER_ID = 'master';
  process.env.MAILTRAP_TOKEN ||= 'test-placeholder';
  t.mock.method(pool, 'query', () => assert.fail('Forbidden request accessed database'));
  t.mock.method(pool, 'connect', () => assert.fail('Forbidden request acquired connection'));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-user')) req.session = { user: { id: req.get('x-user'), is_master: true } }; next(); });
  const routes = [
    ['shows','shows'], ['settings','settings'], ['show-parameters','showParameters'],
    ['labor-rates','laborRates'], ['inventory','inventory'], ['packages','packages'], ['clients','clients'], ['venues','venues'],
  ];
  const mutations = [];
  for (const [folder, name] of routes) {
    const router = (await import(`../${folder}/${name}.routes.js`))[`${name}Router`];
    app.use(`/${folder}`, router);
    for (const layer of router.stack) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) {
        if (!['post','put','patch','delete'].includes(method) || ['/email','/:id/labor-clock'].includes(layer.route.path)) continue;
        mutations.push([method.toUpperCase(), `/${folder}${layer.route.path.replace(/:[a-zA-Z]+/g,'invalid')}`]);
      }
    }
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  for (const [method, path] of mutations) {
    for (const [user, status] of [['',401],['member',403],['new-user',403]]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {method, headers: {'x-user':user,'Content-Type':'application/json'},body:'{"is_master":true,"id":"master"}'});
      assert.equal(response.status,status,`${user} ${method} ${path}`);
    }
  }
  assert.ok(mutations.length > 45);
});

test('capability comes from configured identity and ignores forged roles', () => {
  process.env.MASTER_USER_ID = 'master';
  assert.equal(isBusinessAdmin({id:'member',is_master:true}),false);
  assert.equal(isBusinessAdmin({id:'master'}),true);
  let body;
  me({session:{user:{id:'member',is_master:true}}},{json(value){body=value;}});
  assert.equal(body.user.is_master,false);
  delete process.env.MASTER_USER_ID;
  assert.equal(isBusinessAdmin({id:'master'}),false);
});

test('public registration cannot claim an administrator placeholder account',async t=>{
  process.env.MASTER_USER_ID='master';
  const {register}=await import('./auth.controller.js');
  t.mock.method(pool,'query',async sql=>{assert.match(sql,/select \*/);return {rows:[{id:'master',email:'owner@example.com',is_created:false}]};});
  let status;
  await register({body:{email:'owner@example.com',password:'long-password'},session:{}},{status(value){status=value;return this;},json(){}});
  assert.equal(status,403);
});
