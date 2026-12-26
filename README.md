# Nitro Nocturne sur Netlify

## Mise en ligne (ordinateur avec Node installé, depuis ce dossier)
    npm install
    npx netlify-cli login
    npx netlify-cli deploy --prod

La dernière commande propose de créer le site au premier passage.

## Variables d'environnement (réglages du site Netlify), puis redéployer
- `SESSION_SECRET` : obligatoire, au moins 32 caractères aléatoires.
- `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` : pour le paiement (mode test d'abord).

## Webhook Stripe
Adresse : `https://VOTRE-SITE.netlify.app/api/stripe`
Événements : `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

## Avant d'ouvrir au public
- Les temps et la voiture Pro sont contrôlés par le navigateur, donc falsifiables.
- Manquent : mot de passe oublié, résiliation (portail client Stripe), suppression de compte,
  mentions légales et politique de confidentialité.
- Le classement lit tous les scores à chaque affichage : prévoir une vraie base de données si les joueurs sont nombreux.
