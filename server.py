"""QalaKlima's local web server. Run with: python server.py --open"""

import argparse
from contextlib import closing
import errno
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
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
        SELECT date, tmean FROM forecast WHERE city = ? ORDER BY date
    ''', (city_id,)))
    metrics = records(db.execute('''
        SELECT model, mae, is_selected, validation_mae, test_start, test_end, n_errors
        FROM metrics WHERE city = ? ORDER BY is_selected DESC, mae
    ''', (city_id,)))
    return dict(city=city, cities=cities, years=years, year=year, period=period,
                coverage=coverage, summary=summary, monthly=monthly, comparison=comparison,
                forecast=forecast, forecast_cutoff=coverage['end'], metrics=metrics, source=SOURCE)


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
    if not DATABASE.is_file() or not (UI / 'index.html').is_file():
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
