import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import https from 'node:https'
import path from 'node:path'

const PASSWORD = 'test-password-not-real'
const GIT_OPENSSL = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'

/** 现做一张自签证书，和 LOL 的一样不受系统信任 */
function certificate(folder) {
  const [key, cert, config] = ['key.pem', 'cert.pem', 'openssl.cnf'].map((name) => path.join(folder, name))
  fs.writeFileSync(config, '[req]\ndistinguished_name=who\nprompt=no\n[who]\nCN=fake-league\n')
  const { status, stderr } = spawnSync(fs.existsSync(GIT_OPENSSL) ? GIT_OPENSSL : 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-config', config, '-keyout', key, '-out', cert], { encoding: 'utf8' })
  if (status !== 0) throw new Error(`做不了证书：${stderr}`)
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) }
}

/** 假的 LOL 客户端和游戏接口：真的 HTTPS、真的口令文件，装在临时目录里。`env` 交给桌宠，让它到这里找 */
export async function fakeLeague(folder, { gamePort = 2999 } = {}) {
  const league = { phase: 'None', champion: 0, queue: { id: 2400, gameMode: 'KIWI' }, game: null, asked: [] }
  const secret = certificate(folder)
  const serve = (port, pages, password) => new Promise((resolve, reject) => {
    const server = https.createServer(secret, (request, response) => {
      league.asked.push(`${request.method} ${request.url}`)
      const isRight = !password || request.headers.authorization === `Basic ${Buffer.from(`riot:${password}`).toString('base64')}`
      const page = pages()[request.url]
      response.writeHead(!isRight ? 403 : page === undefined ? 404 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(page ?? {}))
    })
    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
  const client = await serve(0, () => ({ '/lol-gameflow/v1/gameflow-phase': league.phase, '/lol-gameflow/v1/session': { gameData: { queue: league.queue } }, '/lol-champ-select/v1/current-champion': league.champion }), PASSWORD)
  const game = await serve(gamePort, () => (league.game ? {
    '/liveclientdata/gamestats': { gameMode: 'KIWI' }, '/liveclientdata/activeplayername': '我#1',
    '/liveclientdata/playerlist': [{ riotId: '我#1', rawChampionName: `game_character_displayname_${league.game}` }, { riotId: '队友#2', rawChampionName: 'game_character_displayname_Malphite' }],
  } : {}))
  const [install, data] = [path.join(folder, 'League of Legends'), path.join(folder, 'ProgramData')]
  const metadata = path.join(data, 'Riot Games', 'Metadata', 'league_of_legends.live')
  for (const name of [install, metadata]) fs.mkdirSync(name, { recursive: true })
  fs.writeFileSync(path.join(metadata, 'league_of_legends.live.product_settings.yaml'), `product_install_full_path: "${install.replaceAll('\\', '/')}"\n`)
  const lock = path.join(install, 'lockfile')
  return Object.assign(league, {
    env: { ProgramData: data }, open: () => fs.writeFileSync(lock, `LeagueClient:1:${client.address().port}:${PASSWORD}:https`), quit: () => fs.rmSync(lock, { force: true }),
    close: () => { for (const server of [client, game]) { server.closeAllConnections(); server.close() } },
  })
}
