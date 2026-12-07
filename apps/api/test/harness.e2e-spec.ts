import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readdirSync, readFileSync } from 'fs';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import request from 'supertest';
import { listenOnLoopback } from './listen-on-loopback';

/**
 * Guards the harness rule from DEBT-047: an app that supertest reaches through
 * its own per-request `listen(0)` can be answered by another local process.
 */
describe('e2e harness (DEBT-047)', () => {
  it('every suite that builds an app binds it with listenOnLoopback', () => {
    const offenders = readdirSync(__dirname)
      .filter((file) => file.endsWith('.e2e-spec.ts'))
      .filter((file) => {
        const source = readFileSync(join(__dirname, file), 'utf8');
        return (
          source.includes('createNestApplication(') &&
          !source.includes('listenOnLoopback(app)')
        );
      });
    expect(offenders).toEqual([]);
  });

  describe('listenOnLoopback', () => {
    let app: INestApplication<Server>;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({}).compile();
      app = moduleRef.createNestApplication({ logger: false });
      await listenOnLoopback(app);
    });

    afterAll(async () => {
      await app.close();
    });

    it('binds 127.0.0.1, not the dual-stack wildcard', () => {
      const address = app.getHttpServer().address() as AddressInfo | null;
      expect(address?.address).toBe('127.0.0.1');
    });

    it('keeps one listening server across supertest requests', async () => {
      const server = app.getHttpServer();
      const port = (server.address() as AddressInfo | null)?.port;

      await request(server).get('/nothing-here').expect(404);

      expect(server.listening).toBe(true);
      expect((server.address() as AddressInfo | null)?.port).toBe(port);
    });
  });
});
