// Coffre de démonstration : 30 éléments inventés, isolés du vrai coffre (base « chiave-demo »,
// aucun serveur). Les domaines sont réservés aux exemples (example.com, .test).

import { contenuVide, type Contenu, type TypeElement } from '../donnees/types'
import { genererMotDePasse, OPTIONS_MDP_DEFAUT } from './generateur'

export const MOT_DE_PASSE_DEMO = 'demo lagune cerise boussole orage 2026'

const IL_Y_A_2_ANS = new Date(Date.now() - 2 * 365 * 24 * 3600 * 1000).toISOString()

function ident(titre: string, url: string, utilisateur: string, mdp: string, extra: Partial<Contenu> = {}): { type: TypeElement; contenu: Contenu } {
  return {
    type: 'identifiant',
    contenu: { ...contenuVide(), titre, urls: [url], valeurs: { utilisateur, motDePasse: mdp }, ...extra },
  }
}

export function elementsDemo(): { type: TypeElement; contenu: Contenu }[] {
  const fort = () => genererMotDePasse(OPTIONS_MDP_DEFAUT)
  const reutilise = 'Soleil2019!'
  return [
    ident('Banque Exemple', 'https://banque.example.com', 'client.demo', fort(), { favori: true, dossier: 'Finances', etiquettes: ['important'] }),
    ident('Messagerie Démo', 'https://mail.example.org', 'demo@example.org', fort(), { favori: true, dossier: 'Personnel' }),
    ident('Forum Cuisine', 'https://forum-cuisine.example.net', 'chef_demo', reutilise, { dossier: 'Loisirs' }),
    ident('Boutique Mode', 'https://mode.example.com', 'demo@example.org', reutilise, { dossier: 'Achats', etiquettes: ['shopping'] }),
    ident('Ancien Blog', 'https://blog.example.net', 'demo', 'azerty', { dossier: 'Loisirs', mdpChangeLe: IL_Y_A_2_ANS }),
    ident('Réseau Pro Exemple', 'https://pro.example.com', 'prenom.nom.demo', fort(), { dossier: 'Travail', etiquettes: ['pro'] }),
    ident('Hébergeur Web', 'https://hebergeur.example.com', 'admin-demo', fort(), { dossier: 'Travail', mdpChangeLe: IL_Y_A_2_ANS }),
    ident('Compagnie Aérienne', 'https://vols.example.org', 'demo-voyageur', fort(), { dossier: 'Voyages' }),
    ident('Location Vacances', 'https://location.example.net', 'demo@example.org', 'password123', { dossier: 'Voyages' }),
    ident('Musique en ligne', 'https://musique.example.com', 'melomane.demo', fort(), { dossier: 'Loisirs', etiquettes: ['abonnement'] }),
    ident('Vidéo à la demande', 'https://video.example.com', 'demo@example.org', fort(), { dossier: 'Loisirs', etiquettes: ['abonnement'] }),
    ident('Impôts (démo)', 'https://impots.example.test', '0000000000000', fort(), { favori: true, dossier: 'Administratif' }),
    ident('Assurance Santé', 'https://sante.example.test', 'adherent-demo', fort(), { dossier: 'Administratif' }),
    ident('Fournisseur Énergie', 'https://energie.example.com', 'client-demo', fort(), { dossier: 'Maison', mdpChangeLe: IL_Y_A_2_ANS }),
    ident('Opérateur Mobile', 'https://mobile.example.org', '0600000000', fort(), { dossier: 'Maison' }),
    ident('Université Démo', 'https://ent.example.edu', 'etudiant.demo', fort(), { dossier: 'Études', etiquettes: ['M2'] }),
    ident('Bibliothèque', 'https://biblio.example.edu', 'lecteur-demo', '123456', { dossier: 'Études' }),
    ident('Outil de design', 'https://design.example.com', 'demo@example.org', fort(), { dossier: 'Travail' }),
    ident('Covoiturage', 'https://covoit.example.net', 'demo-route', fort(), { dossier: 'Voyages' }),
    ident('Club de sport', 'https://sport.example.com', 'sportif.demo', reutilise, { dossier: 'Loisirs' }),
    ident('Hôtel Exemple', 'https://hotel.example.org', 'demo@example.org', fort(), { dossier: 'Voyages' }),
    ident('Plateforme Vidéo (créateur)', 'https://creer.example.com', 'chaine-demo', fort(), { dossier: 'Travail', etiquettes: ['pro', 'contenu'] }),
    {
      type: 'note',
      contenu: { ...contenuVide(), titre: 'Codes du portail (démo)', notes: 'Portail : 0000\nBoîte aux lettres : 1234', dossier: 'Maison' },
    },
    {
      type: 'note',
      contenu: { ...contenuVide(), titre: 'Réponses aux questions de sécurité', notes: 'Premier animal : inventé\nVille natale : Exempleville', dossier: 'Personnel' },
    },
    {
      type: 'carte',
      contenu: {
        ...contenuVide(),
        titre: 'Carte bancaire de test',
        dossier: 'Finances',
        valeurs: { titulaire: 'DEMO DEMO', numero: '4111 1111 1111 1111', expiration: '12/30', cvc: '123', code: '0000' },
      },
    },
    {
      type: 'identite',
      contenu: {
        ...contenuVide(),
        titre: 'Identité fictive',
        dossier: 'Administratif',
        valeurs: { nom: 'Camille Exemple', naissance: '01/01/1990', adresse: '1 rue de l’Exemple\n00000 Exempleville', telephone: '0100000000', email: 'camille@example.org', document: 'X0000000' },
      },
    },
    {
      type: 'wifi',
      contenu: { ...contenuVide(), titre: 'Wi-Fi maison', dossier: 'Maison', valeurs: { ssid: 'Box-Demo', motDePasse: fort(), securite: 'WPA3' } },
    },
    {
      type: 'wifi',
      contenu: { ...contenuVide(), titre: 'Wi-Fi bureau', dossier: 'Travail', valeurs: { ssid: 'Bureau-Demo', motDePasse: 'bureau2020', securite: 'WPA2' } },
    },
    {
      type: 'cle_api',
      contenu: { ...contenuVide(), titre: 'Clé API météo', dossier: 'Travail', valeurs: { service: 'Météo Exemple', cle: 'demo_' + fort() } },
    },
    {
      type: 'cle_api',
      contenu: {
        ...contenuVide(),
        titre: 'Jeton cartographie',
        dossier: 'Travail',
        valeurs: { service: 'Cartes Exemple', cle: 'demo_' + fort() },
        perso: [{ nom: 'Projet', valeur: 'Atlas démo', masque: false }],
      },
    },
  ]
}
