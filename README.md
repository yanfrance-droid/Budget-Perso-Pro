# Personal Budget Pro (v1.11.2)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-v1.11.2-1d4ed8.svg)](CHANGELOG.md)
[![Runtime](https://img.shields.io/badge/Node.js-v24_Alpine-green.svg)](https://nodejs.org/)
[![Database](https://img.shields.io/badge/SQLite-node:sqlite_WAL-blueviolet.svg)](https://sqlite.org/)
[![Tests](https://img.shields.io/badge/Tests-711%20passing-brightgreen.svg)](package.json)
[![Mobile](https://img.shields.io/badge/PWA-iPhone_%26_Mobile_Pro-0284c7.svg)](#-aper%C3%A7u-desktop--mobile-pro)
[![RAM Footprint](https://img.shields.io/badge/RAM-%3C_60_Mo-success.svg)](#2-stack-technique--architecture)

**Personal Budget Pro** est une application web auto-hébergée (*self-hosted*) de gestion budgétaire, d'anticipation de trésorerie (*cash-flow*), de pilotage d'endettement et de suivi patrimonial, optimisée aussi bien pour le **grand écran PC** que pour un **pilotage au pouce sur iPhone / PWA**.

Conçue pour fonctionner sur serveur domestique ou conteneur Proxmox VE (LXC), elle privilégie la sobriété des ressources (< 60 Mo de RAM au repos), la vélocité native de Node.js 24 (`node:sqlite` en mode WAL) et la souveraineté totale des données financières (aucun cloud tiers, aucun abonnement, aucune télémétrie).

---

## Aperçu Desktop & Mobile Pro

> *Captures haute résolution Retina générées sur une base de démonstration 100 % fictive et isolée.*

### Interface Desktop (`1440 × 900 @2x`)

#### Tableau de bord, Trésorerie & Sentinelles Flash Insights
Vue consolidée avec indicateurs de solde réel vs reste à payer, décomposition des charges obligatoires, conseils prédictifs et pilotage HCSF de l'endettement.
![Tableau de bord Desktop](docs/screenshots/desktop/desktop-01-dashboard.png)

#### Pilotage des Crédits & Épargne Multi-Livrets
| Crédits Actifs & Normes HCSF | Épargne & Livrets (Livret A, LDDS, LEP) |
| :---: | :---: |
| ![Crédits Actifs](docs/screenshots/desktop/desktop-02-credits.png) | ![Épargne et Livrets](docs/screenshots/desktop/desktop-03-epargne.png) |

#### Sauvegardes Pro (SSD Proxmox, Nextcloud WebDAV 2FA & Miroir)
Planificateur en heure locale serveur (`TZ=Europe/Paris`), rétention intelligente, contrôle `PRAGMA integrity_check` et réplication Nextcloud via Mot de passe d'application.
![Sauvegardes Pro](docs/screenshots/desktop/desktop-04-sauvegardes-pro.png)

---

### Expérience Mobile Pro & Pilotage au Pouce (`390 × 844 @2x` — iPhone 15 / Safari & PWA)

Strictement isolée sous `768 px` (sanctuaire Desktop PC intact), l'interface mobile intègre une barre basse « au pouce » à 5 actions avec **FAB `+` contextuel**, des **cartes tactiles à zéro scroll horizontal**, des filtres repliés, des KPI compactés, des cibles tactiles `≥ 44×44 px` et des modales **Bottom Sheet iOS** clavier-proof.

<table>
  <tr>
    <th align="center">Dashboard 2×2 &amp; Barre Pouce</th>
    <th align="center">Dépenses en Cartes (0 Scroll)</th>
    <th align="center">Charges Fixes &amp; Pointage 1 Tap</th>
    <th align="center">Ajout Rapide Bottom Sheet</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/mobile/mobile-01-dashboard.png" alt="Tableau de bord Mobile" width="205" />
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile/mobile-02-depenses-cartes.png" alt="Dépenses Courantes Mobile" width="205" />
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile/mobile-03-charges-fixes.png" alt="Charges Fixes Mobile" width="205" />
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile/mobile-04-bottom-sheet-ajout.png" alt="Bottom Sheet Ajout Rapide" width="205" />
    </td>
  </tr>
</table>

---

## 1. Fonctionnalités Clés

* **Mobile Pro « Pilotage au pouce » & PWA iOS :**  
  Barre de navigation basse dédiée (`Accueil`, `Dépenses`, bouton central **FAB `+`**, `Fixes`, `Plus`), modales en **Bottom Sheet iOS** avec en-tête et boutons `Annuler / Enregistrer` sticky au-dessus du clavier virtuel, listes en cartes tactiles sans défilement horizontal, filtres repliés en accordéon, neutralisation du zoom automatique Safari (`font-size: 16px`), zones de sécurité `safe-area-inset-*` / `100dvh`, cibles `≥ 44×44 px`, manifest PWA et icône Apple `180×180`.
* **Double Lecture de Trésorerie (La Règle d'Or Bancaire) :**  
  Dissociation stricte entre le solde physique en banque à l'instant T (anti-découvert immédiat) et l'atterrissage net de fin de mois après déduction des engagements récurrents et des 3 cartes à débit différé.
* **Moteur d'Amortissement Actuariel & Normes HCSF :**  
  Décomposition exacte de chaque mensualité (Capital amorti + Intérêts + Assurance emprunteur). Calcul de la perte sèche résiduelle banque et suivi de l'effort patrimonial (Immobilier) vs fractionné (Consommation).
* **Frise Chronologique « Trajectoire & Libération » :**  
  Planification ordonnée de l'extinction des dettes avec cumul dynamique du cash-flow permanent restitué au foyer et projection continue du taux d'endettement jusqu'au désendettement total.
* **Moteur Flash Insights (Sentinelles en Mémoire) :**  
  Audit heuristique instantané (< 2 ms) : détection de vulnérabilité conso (> 15 % des revenus), compte à rebours de fin de crédit (≤ 3 mois), surveillance des dérives de charges, fins de contrats et actes médicaux sans remboursement sous 45 jours.
* **Dépenses Courantes & Pointage au Centime :**  
  Suivi des opérations au fil de l'eau avec typologie des moyens de paiement (carte, virement, prélèvement, chèque avec préservation des zéros initiaux ex: `001482`).
* **Export Excel Pack Compact (`.xlsx`) :**  
  Classeur multi-onglets compatible **Microsoft Excel** et **LibreOffice Calc** (formules anglaises `SUM`, `SUMIF`), avec patrimoine épargne réel des livrets actifs, onglet **Crédits** sur 19 colonnes (`Avancement %`, `Échéances payées`, `Échéances restantes`, `Facture réelle restante €`) et synthèse **Épargne**.
* **Diagnostic d'Intégrité (DB Doctor) & Réparations Sécurisées (Safe Healer) :**  
  Scanner forensic 100 % passif vérifiant l'intégrité B-Tree SQLite et 13 règles d'anomalies structurelles réelles. Simulation à blanc (Dry-Run 100 % passif via Savepoint) et application chirurgicale avec sauvegarde physique préalable atomique (`VACUUM INTO`). Démarrage système 100 % passif (Safe Boot).
* **Module Sauvegardes Pro (SSD Proxmox, Nextcloud WebDAV 2FA & Miroir externe) :**  
  Planificateur flexible en heure locale serveur (multi-horaires quotidiens et sélection des jours, rechargé à chaud sans redémarrage Docker), sauvegardes SQLite à chaud (`VACUUM INTO`) vérifiées par `PRAGMA integrity_check`, déduplication si inchangé, rétention intelligente (jours + 1 archive mensuelle le 1er du mois), verrouillage par épingle (`📌`), **Airbag automatique** avant restauration/Safe Healer, réplication Nextcloud WebDAV 100 % compatible 2FA (`Mot de passe d'application` via `fetch` natif) et miroir externe non bloquant.
* **Mode Discret & Thèmes :**  
  Floutage instantané des montants sensibles (défloutage au survol sur PC, *tap-to-reveal* et bouton œil dédiés sur tactile) et thèmes sombre/clair.

---

## 2. Stack Technique & Architecture

* **Backend :** Node.js 24 (LTS Alpine), architecture native sans framework lourd (serveur HTTP natif, requêtes SQL préparées synchrones via `node:sqlite`).
* **Base de données :** SQLite 3 en mode **WAL** (`Write-Ahead Logging`, `PRAGMA synchronous = NORMAL`, cache optimisé à 16 Mo).
* **Frontend :** SPA React 19, TypeScript strict, Vite 8, CSS natif (variables CSS & media queries), Lucide Icons, Recharts v3.
* **Sécurité :** Hachage des mots de passe par `scrypt` (dérivation de clé résistante aux attaques matérielles) couplé à une clé de secours déterministe (`BUDGET-XXXX-XXXX-XXXX`).
* **Empreinte système :** Moins de 60 Mo de RAM consommée au repos, CPU négligeable (< 0,1 % sur Proxmox LXC).
* **Qualité & Tests :** 75 suites de tests automatisées, 711 tests Vitest passants (100 %).

---

## 3. Déploiement Rapide

### Option A : Docker Compose (Recommandé)

```bash
# 1. Cloner le dépôt
git clone https://github.com/yanfrance-droid/Budget-Perso-Pro.git
cd Budget-Perso-Pro

# 2. Configurer l'environnement
cp .env.example .env

# 3. Démarrer le conteneur
docker compose up -d --build

# 4. Vérifier les journaux
docker compose logs -f
```

L'application est accessible sur `http://localhost:3001` (ou `http://IP_SERVEUR:3001`).  
Au premier chargement, configurez votre mot de passe administrateur local et conservez votre clé de secours.  
Sur iPhone (Safari), utilisez *Partager → Sur l'écran d'accueil* pour profiter du mode **PWA plein écran** avec icône dédiée.

### Option B : Script d'Exploitation pour Hôtes Linux / Proxmox VE

Pour les déploiements directs sur Debian / Ubuntu ou conteneur Proxmox LXC, un script d'exploitation automatisé en Bash strict est fourni : [`gestion-personal-budget-pro.sh`](gestion-personal-budget-pro.sh).

```bash
chmod +x gestion-personal-budget-pro.sh
sudo ./gestion-personal-budget-pro.sh
```

**Actions gérées par le script :**
* Installation et initialisation automatique de l'environnement.
* Mise à jour sécurisée avec contrôle d'intégrité préalable (`PRAGMA integrity_check`), sauvegarde physique à chaud (`VACUUM INTO`) et reconstruction Docker.
* Restauration certifiée de base SQLite sans risque d'incohérence WAL.

---

## 4. Intégrité des Données, DB Doctor & Réparations Sécurisées (Safe Healer)

La pérennité d'un budget personnel sur 10 à 20 ans repose sur l'exactitude absolue des données comptables et relationnelles. Personal Budget Pro intègre une console d'ingénierie forensique accessible en permanence dans l'onglet **Paramètres > Serveur & Synchro**.

### 4.1. Distinction Clé : VACUUM vs DB Doctor
* **`VACUUM` (Compactage physique de bas niveau) :**  
  Réorganise les pages B-Tree du fichier SQLite sur le disque, défragmente l'espace libre laissé par les lignes supprimées et vide le journal WAL (`-wal`). Cette opération purement mécanique optimise la vitesse d'accès et l'espace disque, mais ne contrôle ni ne garantit aucune règle financière.
* **`DB Doctor` (Audit logique forensique de haut niveau) :**  
  Exécute 13 requêtes forensiques strictes en **100 % lecture seule** (zéro écriture, zéro risque) pour vérifier la conformité comptable (transactions sans compte, doublons récurrents, mensualités de prêt décorrélées, orphelins de contrats supprimés, remboursements santé isolés).
* **`Safe Boot` (Démarrage passif garanti) :**  
  Le serveur Node.js et les migrations s'exécutent sans aucune mutation silencieuse aveugle au démarrage.

### 4.2. Le Protocole de Réparation en 3 Étapes du DB Healer
Lorsqu'une anomalie relationnelle est détectée par le DB Doctor, le moteur **Safe Healer** propose une résolution sécurisée sous contrôle humain :
1. **Diagnostic Forensic Passif :** Détection et qualification de la gravité (`BLOCKER`, `CRITICAL`, `WARNING`, `INFO`). Si 0 anomalie, le Healer reste au repos en veille active.
2. **Simulation à blanc (`Dry-Run`) :** Exécution sous `SAVEPOINT` SQLite éphémère immédiatement révoqué par `ROLLBACK TO`. Une modale présente le tableau comparatif exact du diff (*Table*, *ID*, *Champ*, *Avant*, *Après*, *Action*) avant toute confirmation.
3. **Application Transactionnelle & Sauvegarde Conforme (`VACUUM INTO`) :** Lors de la validation définitive, une copie physique instantanée est créée dans `data/backups/auto/`. Les mutations sont exécutées avec clés étrangères obligatoires (`PRAGMA foreign_keys = ON;`), validation relationnelle (`PRAGMA foreign_key_check`) et contre-audit immédiat attestant de l'éradication de l'anomalie.

### 4.3. Référentiel des 13 Sondes Forensiques
* `ANOM-01` : Dépense récurrente orpheline de template
* `ANOM-02` : Revenu récurrent orphelin de template
* `ANOM-03` : Mensualité de crédit rattachée à un prêt inexistant
* `ANOM-04` : Virement interne sans compte destinataire valide
* `ANOM-05` : Transaction sans compte bancaire assigné
* `ANOM-06` : Remboursement santé rattaché à une dépense inexistante
* `ANOM-07` : Transaction liée à un organisme verseur supprimé
* `ANOM-08` : Transaction liée à un contrat supprimé avec template_id résiduel
* `ANOM-09` : Doublon de template actif généré dans un même mois
* `ANOM-10` : Contrat récurrent avec compte bancaire invalide
* `ANOM-11` : Catégorie inexistante ou orpheline
* `ANOM-12` : Anomalie de formatage de date ou d'échéance invalide
* `ANOM-13` : Dépenses ou charges prévues non pointées dans un mois clos passé

---

## 5. Persistance & Sauvegardes Pro

Deux volumes locaux suffisent à pérenniser l'ensemble des données :
* `./data:/app/data` : Contient la base de données SQLite `budget.db` et le dossier des sauvegardes (`data/backups/`, `auto/`, `airbag/`).
* `./logs:/app/logs` : Contient les journaux tournants de maintenance technique.

En complément, le module **Sauvegardes Pro** (onglet **Paramètres > Sauvegardes & Restauration**) permet de piloter sans redémarrage Docker :
* **Planning en heure locale serveur (`TZ=Europe/Paris`) :** activation ON/OFF, plusieurs créneaux horaires par jour (ex. `03:00`, `14:00`) et sélection des jours de la semaine.
* **SSD Proxmox prioritaire :** sauvegarde à chaud `VACUUM INTO` contrôlée immédiatement par `PRAGMA integrity_check`, rétention en jours configurable, conservation d'une archive mensuelle (1er du mois), option *« Ignorer si la base n'a pas changé »*, **Airbag automatique** avant restauration ou Safe Healer, et protection individuelle par épingle (`📌`).
* **Synchronisation Nextcloud WebDAV (2FA) :** connexion via `fetch` natif Node.js 24 et **Mot de passe d'application** Nextcloud (jamais renvoyé en clair par l'API), bouton *« Tester la connexion »* (`PROPFIND`/`MKCOL`) et rétention distante indépendante. Une erreur réseau n'affecte jamais la validité de l'instantané local SSD.
* **Miroir externe optionnel (NAS / Freebox) :** montable en volume Docker supplémentaire (ex. `- /mnt/freebox/budget_backups:/mnt/mirror`), avec détection automatique de disponibilité (*Monté / Non monté*) sans jamais bloquer le cycle local.

Les exports complets au format classeur **Microsoft Excel** / **LibreOffice Calc** (`.xlsx`, Pack Compact) et dumps SQLite bruts (`.db`) restent également téléchargeables depuis la même rubrique.

---

## 6. Licence & Avertissement

Ce projet est distribué sous licence libre **MIT** ([`LICENSE`](LICENSE)). Il est fourni en l'état (*As-Is*) pour un usage personnel et la communauté auto-hébergement. L'utilisateur demeure responsable de la sauvegarde et de la sécurisation de ses données d'infrastructure.
