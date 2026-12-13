describe('the fixture page', () => {
  it('shows the heading', () => {
    cy.visit('/index.html');
    cy.get('h1').should('contain', 'Lupin');
  });
});
