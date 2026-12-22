# Friday Deploy

Il est 17:00, on est vendredi, et quelqu'un vient de déployer en production. Tiens jusqu'à 18:00.

Un jeu de survie dans le navigateur : le tir est automatique, tu esquives, tu ramasses de l'expérience et tu choisis tes améliorations (replicas, pare-feu, load balancer…). Le rollback te ramène 3 secondes en arrière.

![Le jeu en cours de partie](docs/screenshot.png)

## Lancer

```
docker compose up --build
```
Puis ouvrir http://localhost:8090.

## Architecture

| Partie | Choix | Raison |
|---|---|---|
| Jeu | JavaScript et Canvas, sans dépendance | Rien à compiler côté navigateur |
| Serveur | Go, site inclus dans le binaire | Un seul fichier à livrer |
| Classement | Redis | Partagé entre les replicas |
| Image | Distroless, utilisateur non root | Surface d'attaque réduite, environ 24 Mo |

Le moteur (`web/js/sim.js`) ne dépend pas du navigateur. Un joueur automatique (`tests/bot.js`) s'en sert pour les tests et l'équilibrage.

## Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `ADDR` | `:8080` | Adresse du jeu |
| `METRICS_ADDR` | `:9090` | Adresse des métriques |
| `REDIS_ADDR` | vide | `hôte:port`. Vide : classement en mémoire, propre à chaque pod |
| `REDIS_PASSWORD` | vide | Mot de passe Redis |
| `SHUTDOWN_DELAY` | `5s` | Attente avant l'arrêt, le temps que le trafic soit redirigé |

## Exploitation

| Route | Port | Usage |
|---|---|---|
| `/healthz` | 8080 | Liveness |
| `/readyz` | 8080 | Readiness, échoue pendant l'arrêt |
| `/api/info` | 8080 | Version et nom du pod |
| `/metrics` | 9090 | Prometheus |

Si Redis tombe, le jeu reste jouable : seul le classement devient indisponible.

## Tests

```
docker run --rm -v "$PWD:/src" -w /src golang:1.27.5-alpine go test ./...
docker run --rm -v "$PWD:/a:ro" -w /a node:lts-alpine node --test tests/sim.test.js
```

## Limite connue

Le score est calculé dans le navigateur. Le serveur refuse les valeurs impossibles, mais un tricheur motivé peut envoyer un faux score plausible.
