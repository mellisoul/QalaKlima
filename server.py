"""QalaKlima's local web server. Run with: python server.py --open"""

import argparse
from contextlib import closing
from datetime import date, timedelta
import errno
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
import os
from pathlib import Path
import sqlite3
import sys
from urllib.parse import parse_qs, unquote, urlsplit
import webbrowser


ROOT = Path(__file__).resolve().parent
UI = ROOT / 'ui'
DATABASE = ROOT / 'data' / 'climate.sqlite3'
MODEL_FILE = ROOT / 'data' / 'scenario-models.json'
FEATURE_ORDER = ['today', 'lag1', 'lag2', 'mean3', 'mean7', 'sin1', 'cos1', 'sin2', 'cos2']
DOWNLOADS = {
    '/download/analysis.ipynb': ROOT / 'analysis.ipynb',
    '/download/temperatures.csv': ROOT / 'data' / 'raw' / 'temperatures.csv',
}
SOURCE = {
    'name': 'ERA5 · Open-Meteo',
    'url': 'https://open-meteo.com/en/docs/historical-weather-api',
}


def open_database():
    connection = sqlite3.connect(DATABASE.as_uri() + '?mode=ro', uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def records(cursor):
    return [dict(row) for row in cursor]


def latest_scenario(db, city):
    rows = list(reversed(db.execute('''
        SELECT date, tmean FROM daily WHERE city = ? ORDER BY date DESC LIMIT 7
    ''', (city,)).fetchall()))
    if len(rows) != 7:
        return None
    first, last = (date.fromisoformat(rows[i]['date']) for i in (0, -1))
    if (last - first).days != 6:
        return None
    return {'origin': last.isoformat(), 'temperatures': [row['tmean'] for row in rows]}


def predict(payload, artifact):
    if not isinstance(payload, dict):
        raise ValueError('Қаланы, күнді және жеті температураны JSON нысаны түрінде жіберіңіз.')
    city = payload.get('city')
    if not isinstance(city, str) or city not in artifact['cities']:
        raise ValueError('Тізімдегі қалалардың бірін таңдаңыз.')
    origin_text = payload.get('origin')
    try:
        origin = date.fromisoformat(origin_text)
    except (ValueError, TypeError):
        raise ValueError('Соңғы күнді ЖЖЖЖ-АА-КК пішімінде енгізіңіз.') from None
    if origin.isoformat() != origin_text or not date(1, 1, 7) <= origin <= date(9999, 12, 24):
        raise ValueError('Соңғы күнді ЖЖЖЖ-АА-КК пішімінде енгізіңіз. Жеті күндік кезеңді тексеріңіз.')
    history = payload.get('temperatures')
    if not isinstance(history, list) or len(history) != 7:
        raise ValueError('Ең ерте күннен бастап қатарынан жеті күннің орташа температурасын енгізіңіз.')
    if any(type(value) not in (float, int) or not -60 <= value <= 55 for value in history):
        raise ValueError('Әр температура −60 пен +55 °C аралығындағы сан болуы керек.')

    fitted = artifact['cities'][city]
    model = fitted['model']
    if model not in ('ridge', 'persistence') or artifact['features'] != FEATURE_ORDER:
        raise RuntimeError('Unrecognized model or feature order')
    epoch = date.fromisoformat(artifact['season']['epoch'])
    forecast = []
    for horizon in range(1, 8):
        target = origin + timedelta(days=horizon)
        value = history[-1]
        if model == 'ridge':
            phase = 2 * math.pi * (target - epoch).days / artifact['season']['period_days']
            features = [history[-1], history[-2], history[-3], sum(history[-3:]) / 3,
                        sum(history) / 7, math.sin(phase), math.cos(phase),
                        math.sin(2 * phase), math.cos(2 * phase)]
            params = fitted['horizons'][str(horizon)]
            value = params['intercept'] + sum(
                params['coef'][i] * (feature - params['mean'][i]) / params['scale'][i]
                for i, feature in enumerate(features)
            )
        forecast.append({'date': target.isoformat(), 'tmean': value,
                         'mae': fitted['horizons'][str(horizon)].get('mae')})
    return {'city': city, 'origin': origin_text, 'model': model, 'forecast': forecast}


def overview(db, city_id, year_arg):
    cities = records(db.execute('SELECT id, name FROM cities ORDER BY name'))
    city = next((item for item in cities if item['id'] == city_id), None)
    if city is None:
        raise ValueError('Тізімдегі қалалардың бірін таңдаңыз.')

    years = [row[0] for row in db.execute('''
        SELECT DISTINCT CAST(substr(date, 1, 4) AS INTEGER) AS year
        FROM daily WHERE city = ? ORDER BY year DESC
    ''', (city_id,))]
    if not years:
        raise ValueError('Бұл қала үшін дерек табылмады.')
    if year_arg is None:
        year = years[0]
    elif year_arg in {str(value) for value in years}:
        year = int(year_arg)
    else:
        raise ValueError('Тізімдегі жылдардың бірін таңдаңыз.')

    arguments = (city_id, f'{year}-01-01', f'{year}-12-31')
    period = dict(db.execute('''
        SELECT MIN(date) AS start, MAX(date) AS end FROM daily
        WHERE city = ? AND date BETWEEN ? AND ?
    ''', arguments).fetchone())
    coverage = dict(db.execute('''
        SELECT MIN(date) AS start, MAX(date) AS end FROM daily WHERE city = ?
    ''', (city_id,)).fetchone())

    # Use the same aggregation and calendar window for every city's comparison.
    aggregates = '''
        ROUND(AVG(tmean), 2) AS mean, MIN(tmin) AS min, MAX(tmax) AS max,
        SUM(CASE WHEN tmax >= 30 THEN 1 ELSE 0 END) AS hot_days,
        COUNT(*) AS days
    '''
    comparison = records(db.execute(f'''
        SELECT cities.id, cities.name, {aggregates}
        FROM daily JOIN cities ON cities.id = daily.city
        WHERE date BETWEEN ? AND ? GROUP BY cities.id, cities.name ORDER BY cities.name
    ''', (period['start'], period['end'])))
    selected = next(row for row in comparison if row['id'] == city_id)
    summary = {key: selected[key] for key in ('mean', 'min', 'max', 'hot_days', 'days')}
    monthly = records(db.execute(f'''
        SELECT CAST(substr(date, 6, 2) AS INTEGER) AS month, {aggregates}
        FROM daily WHERE city = ? AND date BETWEEN ? AND ?
        GROUP BY month ORDER BY month
    ''', arguments))
    forecast = records(db.execute('''
        SELECT date, tmean, mae FROM forecast WHERE city = ? ORDER BY date
    ''', (city_id,)))
    metrics = records(db.execute('''
        SELECT model, mae, is_selected, validation_mae, test_start, test_end, n_errors
        FROM metrics WHERE city = ? ORDER BY is_selected DESC, mae
    ''', (city_id,)))
    return dict(city=city, cities=cities, years=years, year=year, period=period,
                coverage=coverage, summary=summary, monthly=monthly, comparison=comparison,
                forecast=forecast, forecast_cutoff=coverage['end'], metrics=metrics, source=SOURCE,
                scenario=latest_scenario(db, city_id))


class Handler(BaseHTTPRequestHandler):
    def respond(self, body, media_type, status=200, filename=None):
        self.send_response(status)
        self.send_header('Content-Type', media_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if filename:
            self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def json_response(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, allow_nan=False).encode('utf-8')
        self.respond(body, 'application/json; charset=utf-8', status)

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != '/api/predict':
            self.json_response({'error': 'Мұндай мекенжай табылмады.'}, 404)
            return
        if self.headers.get_content_type() != 'application/json':
            self.json_response({'error': 'Деректерді application/json пішімінде жіберіңіз.'}, 415)
            return
        try:
            length = int(self.headers.get('Content-Length', ''))
        except ValueError:
            length = 0
        if not 0 < length <= 4096:
            self.json_response({'error': 'Сұрау көлемі 1–4096 байт аралығында болуы керек.'}, 400)
            return
        try:
            payload = json.loads(self.rfile.read(length).decode('utf-8'))
        except (ValueError, RecursionError):
            self.json_response({'error': 'JSON дерегінің жазылуын тексеріңіз.'}, 400)
            return
        try:
            artifact = json.loads(MODEL_FILE.read_text(encoding='utf-8'))
            if artifact.get('format_version') != 1:
                raise RuntimeError('Unsupported model format')
        except (OSError, ValueError, RuntimeError) as exc:
            self.log_error('Model read error: %s', exc)
            self.json_response({'error': 'Үйретілген модель файлын оқу мүмкін болмады.'}, 500)
            return
        try:
            self.json_response(predict(payload, artifact))
        except ValueError as exc:
            self.json_response({'error': str(exc)}, 400)
        except (KeyError, TypeError, RuntimeError, ArithmeticError, IndexError) as exc:
            self.log_error('Model format error: %s', exc)
            self.json_response({'error': 'Модель параметрлерін тексеріңіз.'}, 500)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == '/api/overview':
            args = parse_qs(url.query, keep_blank_values=True)
            try:
                with closing(open_database()) as db:
                    result = overview(db, args.get('city', ['almaty'])[0], args.get('year', [None])[0])
                self.json_response(result)
            except ValueError as exc:
                self.json_response({'error': str(exc)}, 400)
            except sqlite3.Error as exc:
                self.log_error('Database error: %s', exc)
                self.json_response({'error': 'SQLite дерекқорын оқу мүмкін болмады.'}, 500)
            return

        download = DOWNLOADS.get(url.path)
        if url.path == '/api/source':
            self.json_response(SOURCE)
            return
        if download:
            file = download
        else:
            relative = 'index.html' if url.path == '/' else unquote(url.path[1:])
            file = (UI / relative).resolve()
            if UI not in file.parents:
                self.send_error(404)
                return
        if not file.is_file():
            self.send_error(404)
            return
        media_type = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
        if file.suffix == '.js':
            media_type = 'text/javascript'
        if media_type.startswith('text/'):
            media_type += '; charset=utf-8'
        self.respond(file.read_bytes(), media_type, filename=file.name if download else None)


def main():
    parser = argparse.ArgumentParser(description='QalaKlima local dashboard')
    parser.add_argument('--port', type=int, default=int(os.environ.get('PORT', 8765)))
    parser.add_argument('--host', default=os.environ.get('HOST', '127.0.0.1'))
    parser.add_argument('--open', action='store_true', help='Open the dashboard in your browser')
    args = parser.parse_args()
    if not all(path.is_file() for path in (DATABASE, MODEL_FILE, UI / 'index.html')):
        sys.exit('Extract the complete QalaKlima folder, including ui/ and data/, before running.')
    try:
        server = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as exc:
        if not args.open or exc.errno not in (errno.EADDRINUSE, 10048):
            raise
        server = ThreadingHTTPServer((args.host, 0), Handler)
    with server:
        address = f'http://127.0.0.1:{server.server_port}/'
        print(f'QalaKlima  {address}\nPress Ctrl+C to stop.', flush=True)
        if args.open:
            webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
